#!/usr/bin/env bash
# Backup service of one client stack (docker-compose.yml `backup`), behind
# Settings → Backups. Runs in the same postgres:15-alpine image as the database
# so pg_dump / pg_restore always match the server. It has no Docker access and
# no published port; the API asks it for work through files in $CONTROL_DIR.
#
#   $BACKUP_DIR   the dumps (host directory; the API cannot see it)
#   $CONTROL_DIR  volume shared with the API:
#     requests/<uuid>.req   API → here: action=backup|restore|undo, file=, by=, note=
#     replies/<uuid>.<x>    API → here: migrated | migrate-failed | restarted
#     state.json            here → API: backups, current job, undo, disk
#     restoring             exists during a restore; the deploy refuses to start
#
# A restore never writes into the live database. It loads the backup into
# <db>_restoring, the API brings that copy up to the running release's
# migrations, and only then are the names swapped (one transaction). Any
# failure before the swap leaves the live data exactly as it was. The replaced
# database stays as <db>_before for $UNDO_DAYS days, which is what Undo uses.
# Docs: docs/infra/BACKUP_RESTORE.md · test: scripts/backup/worker.test.sh
set -uo pipefail
umask 077

DB="${POSTGRES_DB:?}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
CONTROL_DIR="${CONTROL_DIR:-/control}"
EVERY_HOURS="${BACKUP_EVERY_HOURS:-6}"
MAX_GB="${BACKUP_MAX_GB:-5}"          # total size of the automatic backups
MIN_FREE_MB="${BACKUP_MIN_FREE_MB:-2048}"
UNDO_DAYS="${BACKUP_UNDO_DAYS:-3}"
MIGRATE_WAIT="${MIGRATE_WAIT:-600}"
RESTART_WAIT="${RESTART_WAIT:-120}"
POLL="${POLL:-3}"
API_UID="${API_UID:-1000}"            # `node` in the API image
STAGE="${DB}_restoring"
PREV="${DB}_before"
KEEP_NEWEST=3

[[ "$DB" =~ ^[a-z_][a-z0-9_]{0,50}$ ]] || { echo "Bad POSTGRES_DB: $DB" >&2; exit 1; }

now() { date +%s; }
log() { echo "$(date -u +%FT%TZ) $*"; }
sql() { psql -X -q -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }
db_exists() { [ "$(sql postgres "SELECT 1 FROM pg_database WHERE datname='$1'")" = 1 ]; }
drop_db() { sql postgres "DROP DATABASE IF EXISTS \"$1\" WITH (FORCE)"; }
free_mb() { df -Pk "$BACKUP_DIR" | awk 'NR==2{print int($4/1024)}'; }
# key=value files, read without ever being sourced
get() { [ -f "$1" ] && sed -n "s/^$2=//p" "$1" | head -1; }

# ── State the page reads ─────────────────────────────────────────────────
JOB="$CONTROL_DIR/job"
job_set() { # key value
  local rest=""; [ -f "$JOB" ] && rest=$(grep -v "^$1=" "$JOB")
  { [ -n "$rest" ] && echo "$rest"; echo "$1=$2"; } > "$JOB.tmp" && mv "$JOB.tmp" "$JOB"
}
job_start() { # id type file by
  printf 'id=%s\ntype=%s\nfile=%s\nby=%s\nstarted=%s\nfinished=0\nphase=starting\nerror=\n' "$1" "$2" "$3" "$4" "$(now)" > "$JOB.tmp" && mv "$JOB.tmp" "$JOB"
}
phase() { job_set phase "$1"; log "[$(get "$JOB" type)] $1"; write_state; }
finish() { job_set phase done; job_set finished "$(now)"; log "done"; write_state; }
fail() { # message: plain words, no quotes or backslashes
  job_set error "$(tr -cd 'A-Za-z0-9 .,:_()/-' <<<"$1")"; job_set finished "$(now)"; job_set phase failed
  log "FAILED: $1"; write_state
}

kind_of() {
  case "$1" in
    backup-auto-*) echo auto;; backup-manual-*) echo manual;; backup-safety-*) echo safety;;
    *predeploy*) echo release;; *) echo nightly;;
  esac
}
created_of() { local c; c=$(get "$1.meta" created); [[ "$c" =~ ^[0-9]+$ ]] && echo "$c" || stat -c %Y "$1"; }
# "<created> <path>", newest first
list_dumps() { local f; for f in "$BACKUP_DIR"/${1:-}*.dump; do [ -s "$f" ] && echo "$(created_of "$f") $f"; done | sort -rn; }

write_state() {
  local tmp="$CONTROL_DIR/state.json.tmp" sep="" c f n undo
  {
    printf '{"updated":%s,"db":"%s","every_hours":%s,"undo_days":%s,"free_mb":%s,"backups":[' "$(now)" "$DB" "$EVERY_HOURS" "$UNDO_DAYS" "$(free_mb)"
    while read -r c f; do
      [ -n "$f" ] || continue
      n=$(basename "$f"); [[ "$n" =~ ^[A-Za-z0-9._-]+$ ]] || continue
      printf '%s{"file":"%s","kind":"%s","created":%s,"bytes":%s,"checked":%s,"by":"%s","note":"%s"}' "$sep" "$n" "$(kind_of "$n")" "$c" \
        "$(stat -c %s "$f")" "$([ "$(get "$f.meta" checked)" = 1 ] && echo true || echo false)" "$(get "$f.meta" by)" "$(get "$f.meta" note)"
      sep=","
    done < <(list_dumps)
    printf '],"undo":'
    undo=$(get "$CONTROL_DIR/undo" switched)
    [ -n "$undo" ] && printf '{"switched":%s,"until":%s}' "$undo" $((undo + UNDO_DAYS * 86400)) || printf null
    printf ',"job":'
    if [ -f "$JOB" ]; then
      printf '{"id":"%s","type":"%s","file":"%s","by":"%s","phase":"%s","started":%s,"finished":%s,"error":"%s"}' \
        "$(get "$JOB" id)" "$(get "$JOB" type)" "$(get "$JOB" file)" "$(get "$JOB" by)" "$(get "$JOB" phase)" "$(get "$JOB" started)" "$(get "$JOB" finished)" "$(get "$JOB" error)"
    else printf null; fi
    printf '}\n'
  } > "$tmp" && chmod 644 "$tmp" && mv "$tmp" "$CONTROL_DIR/state.json"
}

# ── Backing up ───────────────────────────────────────────────────────────
ERR=""
take_dump() { # kind by note
  local at out free
  free=$(free_mb)
  if [ "$free" -lt "$MIN_FREE_MB" ]; then ERR="Not enough free disk space on the server ($free MB left)"; return 1; fi
  at=$(now)
  out="$BACKUP_DIR/backup-$1-$(date -u +%Y%m%dT%H%M%SZ).dump"
  if ! pg_dump -Fc -d "$DB" -f "$out.part"; then rm -f "$out.part"; ERR="The database could not be read"; return 1; fi
  # Reads every byte back, so a cut-off or damaged file never counts as a backup.
  if ! pg_restore -f /dev/null "$out.part"; then rm -f "$out.part"; ERR="The new backup file could not be read back"; return 1; fi
  printf 'created=%s\nchecked=1\nby=%s\nnote=%s\n' "$at" "$2" "$3" > "$out.meta"
  mv "$out.part" "$out"
  log "saved $(basename "$out") ($(du -h "$out" | cut -f1))"
}

remove() { log "removing old $(basename "$1")"; rm -f "$1" "$1.meta"; }

# Automatic: all of the last 2 days, one a day for 14 days, one a week for 8
# weeks, never more than MAX_GB together. By hand: 90 days. Safety: 14 days.
# The newest KEEP_NEWEST automatic ones are never removed. Files made by the
# GitHub workflows (mercon-db-*) are pruned by backup-db.yml, not here.
prune() {
  local t c f age bucket seen=" " i=0 total=0 limit=$((MAX_GB * 1024 * 1024)) kb
  t=$(now)
  while read -r c f; do
    [ -n "$f" ] || continue
    i=$((i + 1)); age=$((t - c)); kb=$(du -k "$f" | cut -f1)
    if [ "$i" -gt "$KEEP_NEWEST" ]; then
      if [ "$age" -ge $((56 * 86400)) ]; then remove "$f"; continue; fi
      if [ "$age" -ge $((2 * 86400)) ]; then
        if [ "$age" -lt $((14 * 86400)) ]; then bucket="d$((c / 86400))"; else bucket="w$((c / 604800))"; fi
        case "$seen" in *" $bucket "*) remove "$f"; continue;; esac
        seen="$seen$bucket "
      fi
      if [ $((total + kb)) -gt "$limit" ]; then remove "$f"; continue; fi
    fi
    total=$((total + kb))
  done < <(list_dumps backup-auto-)
  while read -r c f; do [ -n "$f" ] && [ $((t - c)) -ge $((90 * 86400)) ] && remove "$f"; done < <(list_dumps backup-manual-)
  while read -r c f; do [ -n "$f" ] && [ $((t - c)) -ge $((14 * 86400)) ] && remove "$f"; done < <(list_dumps backup-safety-)
  return 0
}

do_backup() { # id kind by note
  job_start "$1" "$([ "$2" = auto ] && echo auto || echo backup)" "" "$3"; phase saving
  if take_dump "$2" "$3" "$4"; then prune; finish; else fail "$ERR"; return 1; fi
}

# ── Going back ───────────────────────────────────────────────────────────
wait_reply() { # id seconds ok-suffix [fail-suffix]
  local until=$(($(now) + $2))
  while [ "$(now)" -lt "$until" ]; do
    [ -f "$CONTROL_DIR/replies/$1.$3" ] && return 0
    [ -n "${4:-}" ] && [ -f "$CONTROL_DIR/replies/$1.$4" ] && return 1
    sleep 1; write_state
  done
  return 1
}

migrate_copy() { # id database — the API runs the release's own migrations on it
  job_set copy "$2"
  printf '%s' "$2" > "$CONTROL_DIR/migrate-target.tmp" && chmod 644 "$CONTROL_DIR/migrate-target.tmp" && mv "$CONTROL_DIR/migrate-target.tmp" "$CONTROL_DIR/migrate-target"
  phase migrating
  wait_reply "$1" "$MIGRATE_WAIT" migrated migrate-failed
}

open_live() { sql postgres "ALTER DATABASE \"$DB\" WITH ALLOW_CONNECTIONS true"; }

# <incoming> becomes the live database, the live one becomes <db>_before.
switch_to() {
  local incoming="$1" d i left
  drop_db "${DB}_old" || return 1
  sql postgres "ALTER DATABASE \"$DB\" WITH ALLOW_CONNECTIONS false" || return 1
  for i in 1 2 3 4 5 6 7 8 9 10; do
    sql postgres "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$DB','$incoming','$PREV')" >/dev/null
    left=$(sql postgres "SELECT count(*) FROM pg_stat_activity WHERE datname IN ('$DB','$incoming','$PREV')")
    [ "$left" = 0 ] && break; sleep 0.5
  done
  local q="BEGIN;"
  if [ "$incoming" = "$PREV" ]; then
    q="$q ALTER DATABASE \"$PREV\" RENAME TO \"${DB}_old\"; ALTER DATABASE \"$DB\" RENAME TO \"$PREV\"; ALTER DATABASE \"${DB}_old\" RENAME TO \"$DB\";"
  else
    db_exists "$PREV" && q="$q ALTER DATABASE \"$PREV\" RENAME TO \"${DB}_old\";"
    q="$q ALTER DATABASE \"$DB\" RENAME TO \"$PREV\"; ALTER DATABASE \"$incoming\" RENAME TO \"$DB\";"
  fi
  q="$q ALTER DATABASE \"$DB\" WITH ALLOW_CONNECTIONS true; COMMIT;"
  if ! psql -X -q -v ON_ERROR_STOP=1 -d postgres <<<"$q"; then open_live; return 1; fi
  printf 'switched=%s\n' "$(now)" > "$CONTROL_DIR/undo"
  drop_db "${DB}_old" || true
}

after_switch() { # id — the API restarts itself so nothing from the old data stays in memory
  phase restarting
  wait_reply "$1" "$RESTART_WAIT" restarted || log "the API did not confirm its restart"
  finish
}

do_restore() { # id file by
  local id="$1" file="$2" f="$BACKUP_DIR/$2" need extra theirs ours="" ledger="SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1"
  job_start "$id" restore "$file" "$3"
  if ! [[ "$file" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*\.dump$ ]] || [ ! -s "$f" ]; then fail "That backup is no longer on the server"; return; fi
  phase saving
  take_dump safety "$3" "" || { fail "$ERR. Nothing was changed"; return; }
  need=$(($(sql postgres "SELECT pg_database_size('$DB')/1048576") * 3 / 2 + 1024))
  [ "$(free_mb)" -ge "$need" ] || { fail "Not enough free disk space for a second copy of the database (needs $need MB). Nothing was changed"; return; }
  phase loading
  if ! { drop_db "$STAGE" && sql postgres "CREATE DATABASE \"$STAGE\" TEMPLATE template0" \
      && pg_restore --exit-on-error --no-owner --no-privileges -d "$STAGE" "$f"; }; then
    drop_db "$STAGE"; fail "The backup could not be loaded. Nothing was changed"; return
  fi
  # A backup from a newer release than the one running would not fit its code.
  theirs=$(sql "$STAGE" "$ledger") && ours=$(sql "$DB" "$ledger") || theirs=""
  if [ -z "$theirs" ] || [ -z "$ours" ]; then
    drop_db "$STAGE"; fail "The backup does not look like this system. Nothing was changed"; return
  fi
  extra=$(grep -vxF -e "$ours" <<<"$theirs")
  if [ -n "$extra" ]; then drop_db "$STAGE"; fail "The backup is from a newer release than the one running. Nothing was changed"; return; fi
  if ! migrate_copy "$id" "$STAGE"; then drop_db "$STAGE"; fail "The backup could not be brought up to the current release. Nothing was changed"; return; fi
  phase switching
  if ! switch_to "$STAGE"; then drop_db "$STAGE"; fail "Switching databases failed. Nothing was changed"; return; fi
  after_switch "$id"
}

do_undo() { # id by
  job_start "$1" undo "" "$2"
  if [ ! -f "$CONTROL_DIR/undo" ] || ! db_exists "$PREV"; then fail "There is nothing to undo"; return; fi
  sql postgres "ALTER DATABASE \"$PREV\" WITH ALLOW_CONNECTIONS true" || { fail "The kept copy could not be opened. Nothing was changed"; return; }
  # A release may have shipped since the restore: bring the kept copy up to it.
  if ! migrate_copy "$1" "$PREV"; then fail "The kept copy could not be brought up to the current release. Nothing was changed"; return; fi
  phase switching
  if ! switch_to "$PREV"; then fail "Switching databases failed. Nothing was changed"; return; fi
  after_switch "$1"
}

# ── Loop ─────────────────────────────────────────────────────────────────
handle_requests() {
  local r id action file by note
  for r in "$CONTROL_DIR"/requests/*.req; do
    [ -f "$r" ] || continue
    id=$(basename "$r" .req); action=$(get "$r" action); file=$(get "$r" file); by=$(get "$r" by); note=$(get "$r" note)
    rm -f "$r"
    [[ "$id" =~ ^[0-9a-f-]{36}$ && "$by" =~ ^[0-9a-f-]{0,36}$ && "$note" =~ ^[A-Za-z0-9+/=]{0,400}$ && "$file" =~ ^[A-Za-z0-9._-]{0,120}$ ]] || { log "ignored a malformed request"; continue; }
    case "$action" in
      backup) do_backup "$id" manual "$by" "$note";;
      restore|undo)
        touch "$CONTROL_DIR/restoring"
        if [ "$action" = restore ]; then do_restore "$id" "$file" "$by"; else do_undo "$id" "$by"; fi
        rm -f "$CONTROL_DIR/restoring" "$CONTROL_DIR/migrate-target" "$CONTROL_DIR"/replies/*;;
      *) log "ignored an unknown request";;
    esac
  done
}

RETRY_AT=0
auto_backup() {
  local last t; t=$(now); [ "$t" -ge "$RETRY_AT" ] || return 0
  last=$(list_dumps backup-auto- | head -1 | cut -d' ' -f1)
  [ $((${last:-0} / (EVERY_HOURS * 3600))) -lt $((t / (EVERY_HOURS * 3600))) ] || return 0
  do_backup "00000000-0000-0000-0000-000000000000" auto "" "" || RETRY_AT=$(($(now) + 900))
}

expire_undo() {
  local s; s=$(get "$CONTROL_DIR/undo" switched); [ -n "$s" ] || return 0
  [ "$(now)" -ge $((s + UNDO_DAYS * 86400)) ] || return 0
  log "removing the kept copy from before the last restore"
  drop_db "$PREV" && rm -f "$CONTROL_DIR/undo"
}

# Stopped mid-way last time (deploy, reboot): the live database is opened again,
# half-loaded copies are dropped, and a switch that did happen is finished off.
recover() {
  local p; p=$(get "$JOB" phase)
  rm -f "$BACKUP_DIR"/backup-*.part
  db_exists "$DB" && open_live
  drop_db "$STAGE"
  db_exists "$PREV" && [ ! -f "$CONTROL_DIR/undo" ] && printf 'switched=%s\n' "$(now)" > "$CONTROL_DIR/undo"
  case "$p" in
    ""|done|failed) ;;
    restarting) after_switch "$(get "$JOB" id)";;
    *) fail "The backup service was restarted before this finished";;
  esac
  rm -f "$CONTROL_DIR/restoring" "$CONTROL_DIR/migrate-target"
}

[ "${1:-}" = "--lib" ] && return 0 2>/dev/null

mkdir -p "$BACKUP_DIR" "$CONTROL_DIR/requests" "$CONTROL_DIR/replies"
chmod 755 "$CONTROL_DIR"
chown "$API_UID" "$CONTROL_DIR/requests" "$CONTROL_DIR/replies" 2>/dev/null || true
trap 'log "stopping"; exit 0' TERM INT
until sql postgres "SELECT 1" >/dev/null 2>&1; do sleep 2; done
recover
log "Backup service ready: $DB every ${EVERY_HOURS}h"
while :; do
  handle_requests
  auto_backup
  expire_undo
  write_state
  sleep "$POLL" & wait $!
done
