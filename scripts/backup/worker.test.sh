#!/usr/bin/env bash
# Runs the real worker against a throwaway local Postgres, with this script
# playing the API's part. Needs Postgres server binaries (15 or newer):
#   PGBIN=/usr/lib/postgresql/16/bin scripts/backup/worker.test.sh
# Run as root it starts Postgres as the `postgres` user. Touches nothing else.
set -uo pipefail
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}"; export PATH="$PGBIN:$PATH"
HERE=$(cd "$(dirname "$0")" && pwd); W=$(mktemp -d); chmod 755 "$W"
AS=(); [ "$(id -u)" = 0 ] && AS=(runuser -u postgres --) && chown postgres "$W"
export PGHOST="$W" PGPORT=54329 PGUSER=postgres
"${AS[@]}" initdb -D "$W/pg" -U postgres -A trust >/dev/null
"${AS[@]}" pg_ctl -D "$W/pg" -o "-p $PGPORT -k $W -c listen_addresses=" -l "$W/pg.log" -w start >/dev/null
WPID=""
cleanup() { [ -n "$WPID" ] && kill "$WPID" 2>/dev/null; "${AS[@]}" pg_ctl -D "$W/pg" -m immediate stop >/dev/null 2>&1; rm -rf "$W"; }
trap cleanup EXIT
export POSTGRES_DB=app_db BACKUP_DIR="$W/backups" CONTROL_DIR="$W/control" POLL=0.3 MIGRATE_WAIT=6 RESTART_WAIT=6 BACKUP_MIN_FREE_MB=10 API_UID=$(id -u)
C="$CONTROL_DIR"; FAILS=0
ok() { if [ "$2" = "$3" ]; then echo "  ok   $1"; else echo "  FAIL $1: expected '$3', got '$2'"; FAILS=$((FAILS + 1)); fi; }
q() { psql -X -At -d "${2:-app_db}" -c "$1" 2>&1; }
job() { sed -n "s/^$1=//p" "$C/job" 2>/dev/null; }
N=0; uuid() { N=$((N + 1)); ID=$(printf '%08d-0000-4000-8000-000000000000' "$N"); }
send() { uuid; printf 'action=%s\nfile=%s\nby=\nnote=\n' "$1" "${2:-}" > "$W/r"; mv "$W/r" "$C/requests/$ID.req"; }
wait_phase() { for _ in $(seq 1 150); do [ "$(job id)" = "$ID" ] && [[ " $1 " == *" $(job phase) "* ]] && return 0; sleep 0.1; done; echo "  (timed out waiting for $1; at '$(job phase)' $(job error))"; return 1; }
start() { "$HERE/worker.sh" >> "$W/worker.log" 2>&1 & WPID=$!; }
newest() { ls -t "$BACKUP_DIR"/backup-$1-*.dump | head -1 | xargs basename; }

psql -X -q -d postgres -c "CREATE DATABASE app_db"
q "CREATE TABLE _prisma_migrations(migration_name text, finished_at timestamptz, rolled_back_at timestamptz);
   INSERT INTO _prisma_migrations VALUES ('001', now(), null);
   CREATE TABLE trips(id serial primary key, name text); INSERT INTO trips(name) VALUES ('one'),('two')" >/dev/null

echo "Automatic backup on first start"
start; for _ in $(seq 1 100); do [ "$(job phase)" = done ] && break; sleep 0.1; done
ok "saved one" "$(ls "$BACKUP_DIR"/backup-auto-*.dump | wc -l)" 1
sleep 1; ok "does not repeat in the same slot" "$(ls "$BACKUP_DIR"/backup-auto-*.dump | wc -l)" 1

echo "Backup by hand"
send backup; wait_phase done; F=$(newest manual); sleep 1 # state.json follows the job file
ok "state.json is valid and lists it" "$(python3 -c "import json;d=json.load(open('$C/state.json'));print([b['checked'] for b in d['backups'] if b['file']=='$F'])")" "[True]"

echo "Going back"
q "INSERT INTO trips(name) VALUES ('three'); DELETE FROM trips WHERE name='one'; CREATE TABLE newer(x int); INSERT INTO _prisma_migrations VALUES ('002', now(), null)" >/dev/null
send restore "$F"; wait_phase migrating
ok "live data untouched while the copy loads" "$(q "SELECT string_agg(name,',' ORDER BY id) FROM trips")" "two,three"
ok "copy to migrate is the side copy" "$(cat "$C/migrate-target")" app_db_restoring
ok "deploy marker is set" "$([ -f "$C/restoring" ] && echo yes)" yes
q "CREATE TABLE newer(x int); INSERT INTO _prisma_migrations VALUES ('002', now(), null)" app_db_restoring >/dev/null
( sleep 15 | psql -X -d app_db & ) >/dev/null 2>&1 # an open connection must not block the switch
touch "$C/replies/$ID.migrated"; wait_phase restarting; touch "$C/replies/$ID.restarted"; wait_phase done
ok "old data is back" "$(q "SELECT string_agg(name,',' ORDER BY id) FROM trips")" "one,two"
ok "and has the running release's migrations" "$(q "SELECT count(*) FROM _prisma_migrations")" 2
ok "a safety backup was taken first" "$(ls "$BACKUP_DIR"/backup-safety-*.dump | wc -l)" 1
ok "replaced data is kept, closed to connections" "$(q "SELECT datallowconn FROM pg_database WHERE datname='app_db_before'" postgres)" f
sleep 0.5; ok "deploy marker is gone" "$([ -f "$C/restoring" ] && echo yes || echo no)" no

echo "Undo"
send undo; wait_phase migrating; ok "migrates the kept copy" "$(cat "$C/migrate-target")" app_db_before
touch "$C/replies/$ID.migrated"; wait_phase restarting; touch "$C/replies/$ID.restarted"; wait_phase done
ok "everything is as before going back" "$(q "SELECT string_agg(name,',' ORDER BY id) FROM trips")" "two,three"

echo "Failures leave the live data alone"
LIVE="two,three"; live() { ok "live data untouched" "$(q "SELECT string_agg(name,',' ORDER BY id) FROM trips")" "$LIVE"; ok "no half-loaded copy left" "$(q "SELECT count(*) FROM pg_database WHERE datname='app_db_restoring'" postgres)" 0; }
send restore "$F"; wait_phase migrating; touch "$C/replies/$ID.migrate-failed"; wait_phase failed; live
send restore "$F"; wait_phase migrating; wait_phase failed; ok "gives up when the API never answers" "$(job phase)" failed; live
head -c 3000 "$BACKUP_DIR/$F" > "$BACKUP_DIR/mercon-db-cut.dump"; send restore mercon-db-cut.dump; wait_phase failed; live
send restore "../$F"; sleep 1; ok "path outside the folder is ignored" "$([ "$(job id)" = "$ID" ] && echo ran || echo ignored)" ignored
send restore gone.dump; wait_phase failed; live
send backup; wait_phase done; G=$(newest manual); q "DELETE FROM _prisma_migrations WHERE migration_name='002'" >/dev/null
send restore "$G"; wait_phase failed; ok "refuses a backup from a newer release" "$(job error | grep -c newer)" 1; live

echo "Service killed in the middle of a restore"
send restore "$F"; wait_phase migrating; kill -9 "$WPID"; wait "$WPID" 2>/dev/null
psql -X -q -d postgres -c "ALTER DATABASE app_db ALLOW_CONNECTIONS false"
start; wait_phase failed; live; sleep 0.5
ok "deploy marker is gone" "$([ -f "$C/restoring" ] && echo yes || echo no)" no

echo "What is kept"
kill "$WPID"; wait "$WPID" 2>/dev/null; WPID=""; rm -f "$BACKUP_DIR"/*
T=$(date +%s); H=$((T / 86400 * 86400))
for i in $(seq 0 279); do f="$BACKUP_DIR/backup-auto-$(printf %04d "$i").dump"; echo x > "$f"; echo "created=$((H - i * 21600))" > "$f.meta"; done
echo x > "$BACKUP_DIR/mercon-db-1.dump"
( source "$HERE/worker.sh" --lib; prune; prune ) >/dev/null
K=$(ls "$BACKUP_DIR"/backup-auto-*.dump | wc -l)
ok "70 days of 6-hourly backups thin out to about 26 (got $K)" "$([ "$K" -ge 23 ] && [ "$K" -le 30 ] && echo yes)" yes
ok "newest is kept" "$([ -f "$BACKUP_DIR/backup-auto-0000.dump" ] && echo yes)" yes
ok "GitHub's files are left alone" "$([ -f "$BACKUP_DIR/mercon-db-1.dump" ] && echo yes)" yes
( export BACKUP_MAX_GB=0; source "$HERE/worker.sh" --lib; prune ) >/dev/null
ok "size limit still keeps the newest 3" "$(ls "$BACKUP_DIR"/backup-auto-*.dump | wc -l)" 3

[ "$FAILS" = 0 ] && echo "All passed" || { echo "$FAILS failed"; tail -40 "$W/worker.log"; exit 1; }
