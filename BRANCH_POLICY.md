# MERCON — Git Branch & Push Policy

> Owner, 22 Dec 2026: the only branches in use are **`ilan`**, **`dev`** and **`main`**.
> `hysam` and `midlaj` were removed (`midlaj`'s last two unmerged commits are kept in the
> tag `archive/midlaj`). This applies to everyone: AI agents (Claude, Cursor, Copilot,
> Antigravity), IDE tools and developers.

| Branch | What it is | Who pushes |
|---|---|---|
| `ilan` | Working branch: every fix and feature is committed here | Agents and developers |
| `dev` | Integration; deploys to the dev server | Fast-forward from `ilan` only, when the owner asks |
| `main` | Production (mercon.tech) | Nobody pushes — PR from `dev` only (`docs/RELEASE_PROCESS.md`) |

## 1. Working on `ilan`

```bash
git fetch origin
git checkout ilan            # or: git checkout -b ilan origin/ilan
git merge origin/ilan        # pick up others' pushes
git merge origin/dev         # stay current with dev; keep both sides in conflicts
```

Before every push, check both type builds:

- Backend API server: `cd backend/api-server && npx tsc --noEmit`
- Web dashboard: `cd frontend/web-dashboard && npx tsc -b`

Then push explicitly to `ilan`:

```bash
git branch                   # must show * ilan
git push origin ilan
```

## 2. Updating `dev` from `ilan` (when the owner asks)

1. `git fetch origin` and merge `origin/dev` into `ilan`; resolve every conflict by hand,
   keeping both sides' work. Push `ilan`.
2. Only if `ilan` contains all of `origin/dev` (`git merge-base --is-ancestor origin/dev ilan`)
   and nothing is unresolved: `git push origin ilan:dev` — a fast-forward. Never force-push `dev`.

## 3. Releasing to `main`

Open a PR from `dev` into `main`; merging it deploys to production. Never push to `main`.

## 4. Safeguards

- Never `git merge -X theirs` / `-X ours` blindly; read every conflict.
- Never drop or edit a released Prisma migration in `backend/api-server/prisma/migrations/`.
- Keep `packages/shared-types` in step with both the backend and the apps.
- Never force-push `ilan` or `dev`.
- Don't create or push to other branches (`hysam`, `midlaj`, …) unless the owner asks.
