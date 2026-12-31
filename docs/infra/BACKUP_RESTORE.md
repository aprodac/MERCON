# Backups and restore — production (mercon.tech)

## What is backed up

| What | Where | How often | Kept | Protected by |
|---|---|---|---|---|
| **Settings → Backups** (`backup-auto-*`, `backup-manual-*`, `backup-safety-*`) | VPS `/var/backups/<client>/` | every 6 h, by hand, and before every restore (`backup` container) | all for 2 days, then daily for 14 days, then weekly for 8 weeks (max 5 GB); by hand 90 days; safety 14 days | the VPS itself only |
| Database dump (`mercon-db-*`) | VPS `/var/backups/mercon/` | nightly (`backup-db.yml`) + before every deploy (`ci-cd.yml`) | 7 days | the VPS itself only |
| **Encrypted bundle**: database dump + uploaded documents (`/var/lib/mercon/mercon-*uploads`) + the data encryption key (`/etc/aprodac/clients/mercon/secrets.env`) | GitHub Actions artifact `mercon-backup-<run id>` (off the VPS) | nightly | 14 days | `age` encryption to the owner's public key. GitHub never sees the plaintext |
| Whole VPS image | Hostinger weekly backups | weekly | 2 | Hostinger account |
| Whole VPS snapshot | Hostinger snapshot (one at a time) | by hand before risky changes | 24 h | Hostinger account |

Every nightly run also **restores its own dump** into a throwaway Postgres
container (no network, data on tmpfs, removed afterwards). The run fails if
the restored table or migration count differs from production. The run summary
shows the result.

Until `BACKUP_AGE_RECIPIENT` is set, **nothing leaves the VPS** and the run
warns about it. Only the encrypted bundle may ever leave the server.

From 21 to 30 Dec 2026 every nightly run failed at the restore test: its data
was on tmpfs, which counts against the container's 384 MB, and the database had
outgrown it. The data now goes to a throwaway volume on disk.

## Settings → Backups (superadmins)

The page lists every backup on the server and can make one or **go back** to one.
The work is done by the `backup` container (`scripts/backup/worker.sh`); it and
the API only exchange small files in the `backupctl` volume, so the API needs no
Docker access and never sees the dumps.

Going back to a backup:

1. Takes a safety backup of the data as it is now.
2. Loads the chosen backup into a second database, `<db>_restoring`. The live
   one is not touched and people can keep working.
3. The API runs this release's migrations on that copy, so an older backup fits
   the current code. A backup from a *newer* release is refused.
4. Swaps the two names in one transaction. The API then restarts itself: about a
   minute of downtime at most.

Anything that fails before step 4 changes nothing. The replaced database stays
as `<db>_before` for 3 days; **Undo** swaps it back (also bringing it up to the
current release). Work saved between steps 1 and 4 is only in `<db>_before`.

- The page counts what was added since the backup before it lets you confirm.
- Refused when live ZATCA e-invoices were sent after that time: ZATCA keeps them,
  and their numbering and hash chain can't be rolled back.
- **Uploaded files are not part of it.** They stay as they are now.
- It needs free disk for a second copy of the database, and says so if there isn't.
- A production deploy refuses to start while a restore is running.
- Late or stopped backups show red on the page and as an error in the Error console.

Settings (compose env): `BACKUP_EVERY_HOURS` 6, `BACKUP_MAX_GB` 5,
`BACKUP_UNDO_DAYS` 3, `BACKUP_DIR`. Tests: `scripts/backup/worker.test.sh`
(real Postgres, needs its server binaries) and `npm run test:backups` in the API.

## One-time setup: the backup key (owner)

Do this on your own computer, not the VPS.

```bash
# https://github.com/FiloSottile/age — brew install age / apt install age
age-keygen -o mercon-backup-key.txt
# prints: Public key: age1...
```

1. Keep `mercon-backup-key.txt` **offline and in two places** (password manager + an encrypted USB drive, for example). Without it the bundles cannot be opened. Anyone who has it can read the backups.
2. GitHub → repo → Settings → Secrets and variables → Actions → **Variables** → New repository variable: `BACKUP_AGE_RECIPIENT` = the `age1...` public key. (A variable, not a secret: the public key is not sensitive.)
3. Actions → **Backup Production Database** → Run workflow. Check that it has a `mercon-backup-…` artifact and "Restore test passed" in the summary.

If uploads grow past 1.5 GB, the bundle leaves them out and the run fails
with a message. At that point move uploads to real object storage (S3, B2 or
R2 with `restic`/`rclone`); GitHub artifact storage is not meant for that size.

## Server snapshot (whole VPS, one click)

System health → **Server snapshot** → *Take snapshot now* (superadmins only,
recorded in the audit log). It asks Hostinger for a snapshot of the whole
production server; the site stays up meanwhile. Hostinger keeps **one**
snapshot per server — a new one replaces the last. Take one before a big
release or a server upgrade. **Restoring is only in hPanel** (VPS → Snapshot &
backups), on purpose: rolling the whole server back is not a one-click job.

Setup (once):
1. hPanel → Account → **API** → create a token. It can manage the whole
   Hostinger account, so give it an expiry and keep it only as a secret.
2. GitHub → Settings → Secrets and variables → Actions → secret
   **`HOSTINGER_API_TOKEN`**.
3. Optional: variable **`HOSTINGER_VM`** — defaults to production's hostname
   `srv1752379.hstgr.cloud`; a VM id works too.
4. Next production deploy picks them up. Without the token the card just says
   it isn't set up.

Code: `backend/api-server/src/services/hostinger/vpsSnapshot.ts`
(`npm run test:server-snapshot`).

## Restore

### Database only (the usual case)

Use **Settings → Backups → Go back to this**. If the dashboard itself is down, by hand
on the VPS (this writes straight into the live database, with no undo), from the newest local dump:

```bash
ls -lt /var/backups/mercon/ | head
docker cp /var/backups/mercon/<file>.dump mercon-postgres:/tmp/restore.dump
docker exec mercon-postgres pg_restore --clean --if-exists --no-owner --no-privileges \
  -U "$POSTGRES_USER" -d mercon_db /tmp/restore.dump
docker exec mercon-postgres rm /tmp/restore.dump
```

### From the encrypted bundle (VPS lost, or local dumps gone)

```bash
# 1. Download the artifact (Actions → run → Artifacts) and unzip it.
# 2. Decrypt and unpack on a trusted machine:
age -d -i mercon-backup-key.txt mercon-backup-*.tar.gz.age | tar -xzf - -C restore/
#    restore/var/backups/mercon/mercon-db-*.dump
#    restore/var/lib/mercon/mercon-app-uploads/   restore/var/lib/mercon/mercon-uploads/
#    restore/etc/aprodac/clients/mercon/secrets.env
# 3. On the (new) server, before the first deploy:
sudo install -d -m 700 /etc/aprodac/clients/mercon
sudo install -m 600 restore/etc/aprodac/clients/mercon/secrets.env /etc/aprodac/clients/mercon/
sudo rsync -a restore/var/lib/mercon/ /var/lib/mercon/ && sudo chown -R 1000:1000 /var/lib/mercon/mercon-*uploads
# 4. Deploy main (it creates an empty database), then restore the dump as above.
```

**Restore the encryption key before the first deploy.** Otherwise
`client-secrets.sh ensure` creates a *new* key, and every field encrypted
with the old one becomes unreadable.

### Rehearse it

Quarterly: restore the latest bundle on a scratch machine following the steps
above, open a few uploaded documents, and note the date here.

| Date | By | Result |
|---|---|---|
| 2026-12-31 | Claude (sandbox) | Settings → Backups end to end on a database built from the real schema: back up, go back across a migration, undo, and every failure path. **Not yet run in the real containers or on production data: do it on dev first.** |
| 2026-09-30 | Claude (sandbox) | Bundle step, `age` decrypt, and `pg_restore` of the decrypted dump verified against a database built from the repo's migrations (31 tables / 64 migrations, identical). **Not yet run against real production data.** |
