# Linaul Control Center

Aprodac's console for every company on Linaul (`console.linaul.com`): the company list with health and
usage, a New company wizard (kind of business, brand, connection), each company's modules, branding,
maintenance banner and support sessions, platform staff, and a record of everything staff do.

Plan: `docs/linaul-platform/LINAUL_PLATFORM_PLAN.html` (Phase 3). It is its own npm project and its own
Postgres database — never part of a client stack, and it holds no client business data. It talks to
each company's system only through that system's signed platform API (`/platform/*`, Phase 2).

## Who can do what

| Role | Can |
|---|---|
| Owner | Everything: staff, adding and archiving companies, modules, branding, support |
| Support | See companies, check them, change modules / branding / banner, open a company as support |
| Engineer | See companies, check them, add companies and change how they are reached |

Everyone can invite a company's first admin (one-time link). Owner and Support set a company's plan,
limits, trial, read-only and pause on its Plan tab (rules: `packages/shared-types/src/plans.ts`). The Linaul apps look up a company by its
**company code** at the public `GET /api/directory/:code` (name, API address, logo and colour only).

These are platform staff roles. Inside every company the roles stay Admin, Operator, Driver.

Everyone signs in with email + password + a code from an authenticator app (set up at the first
sign-in, required). The first password is given by an Owner and works once; people then choose their own.

**Placeholder staff.** Until the real platform staff are named, the seed makes stand-in Owner /
Support / Engineer accounts (`prisma/staff.placeholder.json`, tagged "Placeholder"). The Owner renames
them (name + email) or switches them off on the Platform staff page.

## Adding a company

The company's own stack must already be running (`scripts/provision/server-setup.sh`, `CLIENT_NAME`).
In the app: Companies → New company → name, kind of business (business pack), brand (name, legal name,
colour, logo) → web and API address + its platform key, from its server:

```bash
sudo bash scripts/provision/client-secrets.sh show-platform <client>
```

"Test connection" must pass before the company is saved. On save, the pack's modules and the brand are
applied to the company's system. The key is stored encrypted and never shown again.

## Settings (environment)

| Variable | What |
|---|---|
| `CC_DATABASE_URL` | Its own Postgres database (compose builds it from `CC_DB_USER` / `CC_DB_PASSWORD`) |
| `CC_JWT_SECRET` | Signs staff sign-ins (`openssl rand -hex 32`) |
| `CC_ENCRYPTION_KEY` | 32 bytes base64 (`openssl rand -base64 32`): encrypts company platform keys and staff authenticator secrets. Back it up: without it the stored keys can't be read |
| `CC_OWNER_EMAIL` / `CC_OWNER_PASSWORD` | First Owner, created only if missing (password works for the first sign-in only) |
| `CC_PLACEHOLDER_PASSWORD` | First-sign-in password of the placeholder staff; leave empty to not create them |
| `PORT` | Default 3070 |

## Run it

Local (needs a local Postgres):

```bash
cd platform/control-center
npm install
npx prisma migrate deploy
npm run seed
npm run dev           # API on :3070, web on :5180 (proxied)
npm test              # sign-in codes, encryption, signature check against the client stack's verifier
```

Server (from the repo root, env file at `/etc/aprodac/control-center.env`, `chmod 600`):

```bash
docker compose -f platform/control-center/docker-compose.yml --env-file /etc/aprodac/control-center.env up -d --build
```

Then point `console.linaul.com` at the server, get its certificate, and install
`nginx/linaul-console.conf`.
