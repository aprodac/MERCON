#!/bin/zsh
# Xcode Cloud post-clone step for the MERCON mobile apps (driver-app / operator-app).
# Called from <app>/ios/ci_scripts/ci_post_clone.sh — Xcode Cloud runs that file
# after cloning the repo and before it builds. Setup: docs/XCODE_CLOUD_SETUP.md
#
# What it does, so the archive is always built from the current code:
#   1. installs Node 22 + CocoaPods (Xcode Cloud machines have neither)
#   2. `npm ci` in the mobile workspace (frontend/mobile-app)
#   3. picks the API: Mercon by branch (main → https://mercon.tech/api, else
#      dev); Linaul → its demo server (or EXPO_PUBLIC_API_URL from the workflow)
#   4. regenerates ios/ with `expo prebuild --clean` + `pod install` — the
#      committed ios/ only exists so Xcode Cloud can find the project; a stale
#      one ships a build that crashes on launch (driver build 101)
#   5. regenerates the workspace's Package.resolved when the project uses Swift
#      packages (operator app: MapLibre). Xcode Cloud builds with automatic
#      package resolution off, so without that file the build fails at
#      "Resolve Package Graph"
#
# Usage: post-clone.sh <app folder name> [client]
#   e.g. post-clone.sh driver-app            (Mercon, native project in ios/)
#        post-clone.sh driver-app linaul     (Linaul, native project in ios-linaul/)
# A client other than mercon has its own native project folder, ios-<client>/,
# so its Xcode Cloud product (own bundle ID, own App Store Connect app) never
# shares a project with Mercon's. Its ci_scripts pass the client name.
set -euo pipefail

APP="${1:?usage: post-clone.sh driver-app|operator-app [client]}"
CLIENT="${2:-mercon}"
REPO="${CI_PRIMARY_REPOSITORY_PATH:?not running on Xcode Cloud (CI_PRIMARY_REPOSITORY_PATH unset)}"
WORKSPACE_DIR="$REPO/frontend/mobile-app"
APP_DIR="$WORKSPACE_DIR/$APP"
if [[ "$CLIENT" == "mercon" ]]; then
  IOS_DIR=ios
else
  IOS_DIR="ios-$CLIENT"
fi

export CI=1
export HOMEBREW_NO_INSTALL_CLEANUP=1
export HOMEBREW_NO_ENV_HINTS=1

echo "== Tools"
if ! command -v node >/dev/null || [[ "$(node -v)" != v22.* ]]; then
  brew install node@22
  export PATH="$(brew --prefix node@22)/bin:$PATH"
fi
command -v pod >/dev/null || brew install cocoapods
echo "node $(node -v) · pod $(pod --version)"

echo "== API for $CLIENT, branch '${CI_BRANCH:-?}'"
case "$CLIENT" in
  mercon)
    if [[ "${CI_BRANCH:-}" == "main" ]]; then
      API_URL=https://mercon.tech/api
    else
      API_URL=https://dev.mercon.tech/api
    fi
    ;;
  linaul)
    # Linaul's own demo server, never a Mercon one. The Xcode Cloud workflow
    # can point a build elsewhere with an EXPO_PUBLIC_API_URL environment variable.
    API_URL="${EXPO_PUBLIC_API_URL:-https://demo.linaul.com/api}"
    # One Linaul app for every company: the first screen asks for the company code and
    # looks it up in the Control Center (DEMO = demo.linaul.com). Set the variable to an
    # empty value in the Xcode Cloud workflow to build a fixed-server app instead.
    COMPANY_DIRECTORY="${EXPO_PUBLIC_COMPANY_DIRECTORY-https://control.linaul.com/api/directory}"
    ;;
  *)
    API_URL="${EXPO_PUBLIC_API_URL:?no API for client $CLIENT: set EXPO_PUBLIC_API_URL in its Xcode Cloud workflow}"
    ;;
esac
# Expo reads .env.local during prebuild and again when Xcode bundles the JS.
# APP_CLIENT picks the brand in app.config.ts (name, bundle ID, icons, logos).
# TestFlight / App Store use Apple's production push servers.
cat > "$APP_DIR/.env.local" <<EOF
APP_CLIENT=$CLIENT
EXPO_PUBLIC_API_URL=$API_URL
APS_ENVIRONMENT=production
EOF
export APP_CLIENT="$CLIENT" EXPO_PUBLIC_API_URL="$API_URL"
if [[ -n "${COMPANY_DIRECTORY:-}" ]]; then
  echo "EXPO_PUBLIC_COMPANY_DIRECTORY=$COMPANY_DIRECTORY" >> "$APP_DIR/.env.local"
  export EXPO_PUBLIC_COMPANY_DIRECTORY="$COMPANY_DIRECTORY"
fi
echo "$APP ($CLIENT) → $API_URL${COMPANY_DIRECTORY:+ · company code via $COMPANY_DIRECTORY}"

# app.config.ts uses the higher of version.json and BUILD_NUMBER, so every
# Xcode Cloud build gets a new build number (set the starting number in
# App Store Connect → Xcode Cloud → Settings → Build Number).
if [[ -n "${CI_BUILD_NUMBER:-}" ]]; then
  echo "BUILD_NUMBER=$CI_BUILD_NUMBER" >> "$APP_DIR/.env.local"
  export BUILD_NUMBER="$CI_BUILD_NUMBER"
fi

echo "== npm ci (mobile workspace)"
cd "$WORKSPACE_DIR"
npm ci --no-audit --no-fund

echo "== expo prebuild (ios, clean)"
cd "$APP_DIR"
# --clean deletes ios/, including ci_scripts/ (Xcode Cloud runs its later
# scripts from there) and TestFlight/ — keep them aside and put them back.
KEEP="$(mktemp -d)"
cp -R "$IOS_DIR/ci_scripts" "$KEEP/"
[[ -d "$IOS_DIR/TestFlight" ]] && cp -R "$IOS_DIR/TestFlight" "$KEEP/"
RESOLVED=("$IOS_DIR"/*.xcworkspace/xcshareddata/swiftpm/Package.resolved(N))
(( ${#RESOLVED} )) && cp "${RESOLVED[1]}" "$KEEP/Package.resolved"
npx expo prebuild --platform ios --clean --no-install
if [[ "$IOS_DIR" != "ios" ]]; then
  # Prebuild always writes ios/. Its paths are relative to the app folder
  # (../node_modules, ../targets), so the project works one level down in
  # ios-<client>/ just the same.
  rm -rf "$IOS_DIR"
  mv ios "$IOS_DIR"
fi
cp -R "$KEEP/ci_scripts" "$IOS_DIR/"
[[ -d "$KEEP/TestFlight" ]] && cp -R "$KEEP/TestFlight" "$IOS_DIR/"

echo "== pod install"
cd "$IOS_DIR"
# The "Bundle React Native code" build phase finds Node through this file.
echo "export NODE_BINARY=$(command -v node)" > .xcode.env.local
LANG=en_US.UTF-8 pod install

# Swift packages (added to the project by prebuild, e.g. MapLibre) need
# Package.resolved next to the workspace — Xcode Cloud won't resolve without it.
# Start from the committed pins, then let Xcode update them to match the
# freshly generated project (a package version bump in npm changes them).
WORKSPACE=(*.xcworkspace(N))
if grep -q XCRemoteSwiftPackageReference ./*.xcodeproj/project.pbxproj; then
  echo "== Swift packages: resolve"
  SWIFTPM_DIR="${WORKSPACE[1]}/xcshareddata/swiftpm"
  mkdir -p "$SWIFTPM_DIR"
  [[ -f "$KEEP/Package.resolved" ]] && cp "$KEEP/Package.resolved" "$SWIFTPM_DIR/"
  xcodebuild -resolvePackageDependencies -workspace "${WORKSPACE[1]}" -scheme "${WORKSPACE[1]:r}"
  [[ -f "$SWIFTPM_DIR/Package.resolved" ]] || { echo "Package.resolved was not created"; exit 1; }
  cat "$SWIFTPM_DIR/Package.resolved"
fi
rm -rf "$KEEP"

echo "== Ready: $(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' ./*/Info.plist) ($(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' ./*/Info.plist))"
