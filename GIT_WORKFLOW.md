# MERCON — Git Workflow

The branch rules are in **`BRANCH_POLICY.md`**: work on `ilan`, fast-forward `dev` from
`ilan` when the owner asks, release to `main` only through a PR from `dev`.

## Daily workflow

```bash
# 1. Start from the latest ilan and dev
git fetch origin
git checkout ilan
git merge origin/ilan
git merge origin/dev

# 2. Make the change, then check the builds
cd backend/api-server && npx tsc --noEmit && cd -
cd frontend/web-dashboard && npx tsc -b && cd -

# 3. Commit (and update PROGRESS.md in the same change) and push to ilan only
git add <files>
git commit -m "<clear summary>"
git push origin ilan
```

## Putting it on dev (owner asks)

```bash
git fetch origin
git merge origin/dev            # into ilan; keep both sides' work in conflicts
git push origin ilan
git merge-base --is-ancestor origin/dev ilan && git push origin ilan:dev
```
