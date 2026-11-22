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
- **Demo server deploy** — `.github/workflows/ci-cd-linaul.yml` (manual) and
  `nginx/linaul-demo.conf`.

## One-time setup (in this order)

### 1. Demo server (owner, ~30 min)
1. Buy a small VPS for Linaul (Ubuntu 24.04, 4 GB RAM). Not Mercon's servers.
2. Cloudflare → `linaul.com` → DNS → add **A** record `demo` → the VPS IP,
   proxy status **DNS only** (grey cloud) so the server can get its certificate.
3. GitHub → repo → Settings → Actions → Runners → New self-hosted runner → copy
   the token, then on the VPS as root:
   `RUNNER_TOKEN=<token> bash scripts/provision/server-setup.sh linaul`
4. GitHub → Settings → Secrets and variables → Actions → add
   `LINAUL_POSTGRES_USER`, `LINAUL_POSTGRES_PASSWORD`, `LINAUL_JWT_SECRET`,
   `LINAUL_SEED_ADMIN_PASSWORD` (new random values — never Mercon's).
5. Actions → **Deploy Linaul demo server** → Run on `main` (the workflow file
   must be on `main` first, i.e. after the next release). It ends with
   `✓ https://demo.linaul.com/api is up`.
6. Sign in at `https://demo.linaul.com` as `admin` / `operator` with
   `LINAUL_SEED_ADMIN_PASSWORD`. The database starts empty (no demo data is
   seeded). Add a driver under Drivers so the driver app has someone to log in as.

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
Same as Mercon's in `docs/XCODE_CLOUD_SETUP.md`, but on the Linaul project:
1. Pull the branch that has `ios-linaul/`, then
   `cd frontend/mobile-app && npm ci`.
2. `cd driver-app/ios-linaul && pod install` (the project is already
   generated; this only adds Pods).
3. Open `driver-app/ios-linaul/LinaulDriver.xcworkspace` → Integrate → Create
   Workflow. Product **LinaulDriver**, app *Linaul Driver*.
   - Name exactly `TestFlight`. Start condition: manual only.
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
