# Linaul Control Center

Aprodac's console for every company on Linaul (`control.linaul.com`): the company list with health and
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

Everyone can add accounts to a company from its page (**Add account** / Accounts tab): Admin or Operator with a username + password, or a Driver with phone + licence and an optional app password; they can sign in straight away (`POST /platform/accounts` on the company's system, which applies its plan limits and duplicate checks; passwords are never stored in the Control Center). The New company wizard's First admin step makes the first Admin the same way (username + password), and the company page then shows their sign-in details once. Owner and Support set a company's plan,
limits, trial, read-only and pause on its Plan tab (rules: `packages/shared-types/src/plans.ts`). The Linaul apps look up a company by its
**company code** at the public `GET /api/directory/:code` (name, API address, logo and colour only).

**Change an account** (Accounts tab → **Manage**, Owner / Support / Engineer): set a new password for an Admin, Operator
or driver (shown once, never kept here), or switch an Admin / Operator off and on. Linaul's own accounts are never listed,
and a company's last active Admin can't be switched off (`PUT /platform/accounts/:kind/:id`).

**Demo data** (Demo data tab, companies marked **Demo**, Owner / Support): **Load** a demo pack into an empty company,
**Reset** (remove the company's trips, customers, drivers, trucks, quotations and finance, then load the pack fresh) or
**Clear**. Office accounts, settings and the plan stay. Typing the company's short name confirms. The company's server
does it only when it runs with `DEMO_DATA=on` — set on the Linaul demo stack only (`ci-cd-dev.yml`) — so a live company
can't be wiped from here (`GET/POST /platform/demo-data`, `backend/api-server/src/services/demo/`). Packs: Tamil Nadu
transporter. A new demo company: put up a stack with `DEMO_DATA=on`, add it here with status Demo, then Load.

**Region.** Company → Settings → Region (Owner, Support): the country sets the company's time zone, phone code and currency (India → INR, shown as ₹ across the dashboard; Saudi Arabia → SAR), plus the company bata per day and diesel price per litre. Saved on their system through `PUT /platform/config` (`region`, `defaultBataPerDay`, `fuelPricePerLitre`); the dashboard picks up a new currency the next time it opens.

These are platform staff roles. Inside every company the roles stay Admin, Operator, Driver.

Everyone signs in with email + password (no two-step code, owner 30 Nov). The password is given by an
Owner; people can change it under My account.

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

## Where it runs today

On the Mercon dev server (82.29.167.128), next to the Linaul demo (`demo.linaul.com`), as its own compose
project `linaul-control` with its own database volume — never the production server. Every push to `dev`
deploys it in the `linaul-control` job of `.github/workflows/ci-cd-dev.yml` (a failure there never fails
the dev deploy), then serves `https://control.linaul.com` once its DNS record points at the server:

- Cloudflare → `linaul.com` → DNS → **A** record `control` → `82.29.167.128`, proxy **DNS only** (grey cloud).
  Added later? Re-run the dev workflow (Actions → CI/CD Pipeline (Dev) → Run workflow) to get the certificate.

**The Linaul demo is listed by the deploy.** Each deploy registers `demo.linaul.com` as the company
**Linaul Demo** (short name `linaul`, status Demo, company code `DEMO`, pilot ring) with the demo's own
platform key read on the server (`src/server/registerClient.ts`; nothing is applied to the demo). Already
listed: only its addresses and key are kept up to date, so changes made in the app stay.

The keys live in `/etc/aprodac/control-center.env` on that server (root only), made on the first deploy.
**Back up `CC_ENCRYPTION_KEY`** off the server: without it the stored company keys can't be read.

**First sign-in (Owner).** Set the repository secrets `LINAUL_CC_OWNER_EMAIL` and `LINAUL_CC_OWNER_PASSWORD`
before the first deploy, or read what the first deploy made on the server:

```bash
sudo grep -E '^CC_OWNER_(EMAIL|PASSWORD)=' /etc/aprodac/control-center.env
```

(`owner@linaul.com` and a random password when no secrets were set.) Sign in with it; change it under My account if you like.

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

Then point `control.linaul.com` at the server, get its certificate, and install
`nginx/linaul-control.conf`.
