# Linaul apps — Linaul Driver + Linaul Operator on TestFlight

Linaul is the product; Mercon is one client of it. The Linaul apps are the
same driver and operator apps as Mercon's, built with `APP_CLIENT=linaul`:
own name, bundle IDs, icons, logos, colours and server. Mercon's apps are not
changed by any of this (`APP_CLIENT` defaults to `mercon`).

| | Linaul Driver | Linaul Operator |
|---|---|---|
| Bundle ID (iOS + Android) | `com.linaul.driver` | `com.linaul.operator` (+ `com.linaul.operator.NotificationService`) |
| Native iOS project (Xcode Cloud) | `driver-app/ios-linaul/LinaulDriver.xcworkspace` | `operator-app/ios-linaul/LinaulOperator.xcworkspace` |
| Server | `https://demo.linaul.com/api` | same |
| Apple account | same as Mercon (team `Z83Y9VJTKH`) | same |

## What the code already does

- **Brand on screen** — `shared/lib/brand.ts`: name, logo (login), mark (top
  bars, drawer, splash overlay), support address. Copy that names Mercon goes
  through `brandText()` (all `t()` / `translate()` strings automatically), so a
  Linaul build says "Linaul" and a Mercon build is word-for-word unchanged.
- **Build profile** — `linaul` in each app's `app.config.ts`. A Linaul build
  refuses to start without its own API address and never uses Mercon's EAS
  project (push stays off until Linaul has one — see "Later").
- **Xcode Cloud** — each app has its own Linaul native project in `ios-linaul/`
  with its own `ci_scripts/`, which call `shared/tooling/xcode-cloud/post-clone.sh <app> linaul`.
  On every build it regenerates `ios-linaul/` from the current code
  (`expo prebuild --clean`), sets `APP_CLIENT=linaul` and the demo server.
  `ios-linaul/` is generated: never edit it by hand (only `ci_scripts/`).
- **GitHub button** — Actions → "iOS Build (Xcode Cloud)" has `linaul-driver`,
  `linaul-operator`, `linaul-both`.
- **Demo server deploy** — `linaul-demo` job in `.github/workflows/ci-cd-dev.yml`
  and `nginx/linaul-demo.conf`.

## One-time setup (in this order)

### 1. Demo server (owner, ~5 min)
For now the demo runs on the **Mercon dev server** (82.29.167.128) as its own
stack — project `linaul`, own database (`linaul_pgdata`), own uploads, own JWT
key and database password (made on the server in
`/etc/aprodac/clients/linaul/stack.env`), API on 3052, web on 3062. The
production server is not touched. It deploys in the `linaul-demo` job of
`ci-cd-dev.yml`, right after every dev deploy, reusing the images that job
built. If it fails, the dev deploy still counts as passed (check the job).

The first deploy builds Linaul's empty database straight from the schema and
marks every migration as applied (replaying all migrations from zero fails on
an old one that only fits Mercon's databases). It does this only while the
Linaul database has no users; after that, deploys apply new migrations normally.

1. Cloudflare → `linaul.com` → DNS → add **A** record `demo` → `82.29.167.128`,
   proxy status **DNS only** (grey cloud), so the server can get its certificate.
2. Merge to `dev`. The next dev deploy starts the stack and, once the DNS
   record resolves, gets the certificate and turns on `https://demo.linaul.com`.
   (Added the record later? Re-run the dev workflow from Actions.)
3. Sign in at `https://demo.linaul.com` as `admin` or `operator`. The first
   password is the dev server's admin password (`DEV_SEED_ADMIN_PASSWORD`),
   unless a `LINAUL_SEED_ADMIN_PASSWORD` secret was added before the first
   deploy — change it after signing in. The database starts empty (no demo data
   is seeded). Add a driver under Drivers so the driver app has someone to log in as.

Later, when Linaul gets its own VPS (`scripts/provision/server-setup.sh linaul`),
move the stack there and point the DNS record at it.

### 2. App Store Connect (owner, ~15 min, any computer)
1. developer.apple.com → Identifiers → register App IDs
   `com.linaul.driver`, `com.linaul.operator`, `com.linaul.operator.NotificationService`
   (Push Notifications on all three; Communication Notifications on
   `com.linaul.operator`). Xcode Cloud's automatic signing can also create them.
2. App Store Connect → Apps → **+ New App** twice: "Linaul Driver"
   (`com.linaul.driver`) and "Linaul Operator" (`com.linaul.operator`).
   If a name is taken on the App Store, add a word (e.g. "Linaul Driver App");
   the name on the phone stays "Linaul Driver".
3. TestFlight → create an internal group for each app and add testers.

### 3. Xcode Cloud workflows (Hysam, on the Mac, ~20 min per app)
**Done 2026-11-24:** products LinaulDriver + LinaulOperator, App Store Connect apps
"LinaulDriver" / "LinaulOperator" (created by Xcode), workflow `Internal TestFlight Build`
(manual start, Archive → TestFlight internal). The auto-made `Default` workflows are switched off.
No TestFlight tester groups yet — add them in App Store Connect → TestFlight.

Same as Mercon's in `docs/XCODE_CLOUD_SETUP.md`, but on the Linaul project:
1. Pull the branch that has `ios-linaul/`, then
   `cd frontend/mobile-app && npm ci`.
2. `cd driver-app/ios-linaul && pod install` (the project is already
   generated; this only adds Pods).
3. Open `driver-app/ios-linaul/LinaulDriver.xcworkspace` → Integrate → Create
   Workflow. Product **LinaulDriver**, app *Linaul Driver*.
   - Name `Internal TestFlight Build` (what Xcode's distribution setup names it; the GitHub button looks for that name on `com.linaul.*`). Start condition: manual only.
   - Archive action: iOS, scheme `LinaulDriver`, distribution TestFlight
     (internal testing). Post-action: TestFlight internal group.
   - No environment variables needed (to point a build at another server,
     set `EXPO_PUBLIC_API_URL`).
4. Repeat for `operator-app/ios-linaul/LinaulOperator.xcworkspace`
   (product **LinaulOperator**, app *Linaul Operator*).
5. Don't commit what `pod install` changes (Pods are ignored; `Podfile.lock`
   is optional).

### 4. Build
Actions → "iOS Build (Xcode Cloud)" → branch → `linaul-both`. Or
`gh workflow run ios-xcode-cloud.yml --ref <branch> -f app=linaul-both`.
About 30 minutes later both builds are in TestFlight.

## Later (not needed for TestFlight)
- **Push notifications**: create Expo projects for the two Linaul apps (with
  Linaul's APNs key) and put their IDs in the `linaul` profiles (`easProjectId`).
- **Android / Play**: `APP_CLIENT=linaul` Codemagic workflows + a Play Console
  app for `com.linaul.driver` / `com.linaul.operator`.
- **Demo data** for sales demos on demo.linaul.com (owner decision — the seed
  stays accounts-only by rule).
- Linaul's own support mailbox (today the app shows the linaul.com contact address).

## Company code (one Linaul app for every company)

A Linaul build can ask for a **company code** instead of using one fixed server.
Xcode Cloud Linaul builds do this by default since 30 Nov (`post-clone.sh` sets `EXPO_PUBLIC_COMPANY_DIRECTORY=https://control.linaul.com/api/directory`; set it empty in the Xcode Cloud workflow for a fixed-server build). Company code `DEMO` = demo.linaul.com. Built with
(the Linaul Control Center's public directory). The first screen is then "Your company":
the person types the code (set per company in the Control Center → company → Settings),
confirms the company's name and logo, and signs in to that company's server. The sign-in
screen shows the company with "Change company". Without that variable the build keeps
using `EXPO_PUBLIC_API_URL` as before. Code: `shared/lib/company.ts`,
`shared/lib/company-context.tsx`, `shared/screens/CompanyCodeScreen.tsx`.
