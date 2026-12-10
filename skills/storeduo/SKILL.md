---
name: storeduo
description: Ship any Flutter app or Capacitor-wrapped PWA/web app to Google Play and Apple TestFlight (App Store) via GitHub Actions, without a Mac. Use when the user invokes /storeduo or wants to ship a Flutter app, turn a PWA/website/web app into an iOS/Android mobile app with Capacitor, configure Fastlane/GitHub Actions mobile CI/CD, or prepare a mobile project for App Store / Google Play deployment.
argument-hint: "[check | init | secrets]"
user-invocable: true
---

# storeduo — Ship any Flutter or Capacitor app to App Store & Google Play via GitHub Actions

Use the `storeduo` CLI (`npx storeduo` or `storeduo` if installed) for all deterministic checks, Flutter / PWA detection, icon validation, and workflow/Fastfile generation. Never hand-write `.github/workflows/storeduo.yml`, `.github/workflows/storeduo-ci.yml`, or `fastlane/Fastfile` from scratch — always generate them via `storeduo init`.

## Slash command actions

When invoked with an argument (`$ARGUMENTS`):
- `/storeduo` (no argument): Run the full end-to-end workflow (Steps 1–8).
- `/storeduo check`: Run Step 1 (`check --json`) and summarize blockers, detected Flutter/PWA metadata, and store-review warnings, then ask if the user wants to fix them and continue to `init`.
- `/storeduo init`: Run Steps 4–6 (confirm App Name, App ID, platforms, release trigger, PR CI, icon → `storeduo init` → install & verify local build).
- `/storeduo secrets`: Run Steps 7–8 (free iOS AltStore test or full store setup, `gh secret set`, `storeduo secrets --check`, and verify the first GitHub Actions release).

## Workflow

Follow these steps in order:

### 1. Audit the project
Run:
```sh
npx storeduo check --json
```
- If the app lives in a monorepo subfolder (e.g. `apps/web` or `apps/mobile`), pass `--dir apps/mobile`.
- Inspect `kind` (`flutter`, `capacitor`, `web-build`, `static-html`, etc.), `framework`, `pwa` (for web apps), `flutterVersion` / `androidAppId` / `iosBundleId` / `androidGradleSigningConfigured` (for Flutter), `serverBlockers`, `findings`, and `reviewFindings`.

### 2. Resolve blockers in code
- **`flutter`**:
  - Ensure `pubspec.yaml` has a valid `version: X.Y.Z+build` (no `-beta` suffixes).
  - Ensure `android/` and `ios/` exist (`flutter create --platforms=android,ios .`) and replace any `com.example.*` IDs in `android/app/build.gradle(.kts)` and `ios/Runner.xcodeproj/project.pbxproj`.
  - `storeduo init` safely auto-patches standard Flutter `android/app/build.gradle(.kts)` files to load `android/key.properties` for release signing; if the Gradle file is customized, wire `key.properties` manually before releasing.
- **`needs-server`**: Capacitor wraps static web files (`index.html` + JS/CSS/assets) and cannot run a local server inside the phone.
  - Explain the exact `serverBlockers` to the user.
  - For Next.js apps, see `references/frameworks.md` to switch to static export (`output: "export"`, `images: { unoptimized: true }`, client-side calls to a hosted API).
  - For server-rendered backends (Django, Rails, Laravel, Express, etc.), confirm with the user how to point the static frontend at their hosted API before proceeding.
- **`custom-web` / `unknown`**: Identify the static build command and output folder (`webDir`) containing `index.html`. See `references/frameworks.md`.
- **Version format**: `package.json` `version` must be `X.Y.Z` (or `X.Y.Z+N` in `pubspec.yaml` for Flutter; Apple refuses suffixes like `-beta`).

### 3. Polish store-readiness warnings with the user
Summarize `reviewFindings` briefly and offer to apply quick wins before shipping:
- **Flutter iOS usage descriptions (`ios-usage-descriptions`)**: Add required `NS*UsageDescription` strings (e.g. `NSCameraUsageDescription`, `NSFaceIDUsageDescription`) to `ios/Runner/Info.plist` for detected plugins.
- **PWA Service Worker (`pwa-service-worker`)**: Capacitor already bundles your web files locally. Guard `navigator.serviceWorker.register(...)` behind `!window.Capacitor?.isNativePlatform()` so a stale PWA cache never serves old code after an app store update.
- **Safe areas (`pwa-safe-area`)**: Add `viewport-fit=cover` to `<meta name="viewport">` and pad fixed headers/footers with `env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` for iOS notches and Android edge-to-edge bars.
- **Apple 4.2 / Google Play webview-spam (Capacitor/web only)**: Suggest native touches (`@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/haptics`, `@capacitor/share`, and Android hardware back-button handling via `@capacitor/app`).
- **Privacy policy**: Add a `/privacy` page or confirm their hosted privacy policy URL.
- **Account deletion (Apple 5.1.1(v))**: Required inside the app if users can sign up.
- **Payments (Apple 3.1.1 / Play Payments)**: Digital goods/subscriptions must use native IAP; physical goods/services may use external checkout.
- **Offline fallback**: Show a friendly offline state instead of a blank error screen.

### 4. Confirm app identity & release mode
Ask the user to confirm (pre-fill suggestions from Flutter/PWA metadata if detected, never invent an App ID):
1. **App Name**: 1–30 characters (App Store limit).
2. **App ID**: Reverse-domain format (e.g. `com.yourname.yourapp`). Warn that **neither store allows changing the App ID after the first upload**, and placeholder IDs (`com.example.*`, `io.ionic.starter`) are rejected.
3. **Platforms**: Android, iOS, or both.
4. **Release trigger**:
   - `cadence` *(recommended for active apps — Duitful-style)*: minor version bumps on `main` (`1.2.0` → `1.3.0`) release immediately; patch bumps (`1.2.1`) batch into a weekly Tuesday release; `v*` tags release on demand; releases auto-tag `v<version>` so nothing ships twice.
   - `tag` *(default)*: builds & uploads on `v*` tags (`git tag v1.0.0 && git push origin v1.0.0`) or manual **Run workflow**.
   - `branch`: auto-deploys to Google Play Internal Testing & TestFlight on every push to `main` (note: burns a macOS runner on every commit).
5. **PR CI workflow (`--ci`)**: Recommend enabling `--ci` to generate `.github/workflows/storeduo-ci.yml`, which verifies builds on every PR (`flutter analyze`, `flutter test`, `flutter build apk --release` for Flutter; web + Android bundle for Capacitor).
6. **App icon**: A 1024×1024 non-transparent PNG. Validate it first:
   ```sh
   npx storeduo verify-icon path/to/icon.png --ios --json
   ```
   For Capacitor, `--icon` configures `@capacitor/assets` with CI guard; for Flutter, `--icon` copies the PNG and writes `flutter_launcher_icons.yaml`.

### 5. Generate mobile CI & Fastlane files
Preview with `--dry-run` if helpful, then run:
```sh
# Flutter project (auto-detected via pubspec.yaml):
npx storeduo init \
  --platforms android,ios \
  --trigger cadence \
  --ci \
  --icon path/to/icon.png \
  --json

# Capacitor / Web project:
npx storeduo init \
  --app-id com.yourname.yourapp \
  --app-name "Your App" \
  --web-dir dist \
  --platforms android,ios \
  --trigger cadence \
  --ci \
  --icon path/to/icon.png \
  --json
```
Add `--dir <subdir>` for monorepos, `--flutter-version <ver>` to pin Flutter SDK, `--build-cmd "<cmd>"` for custom web builds, and `--branch <name>` if the default branch isn't `main`.

### 6. Install dependencies & verify local build
1. For Flutter: run `flutter pub get`, `flutter analyze`, and `flutter test` (and `dart run flutter_launcher_icons` if `--icon` was passed).
2. For Capacitor: run the project's package manager install (`npm install`, `pnpm install`, `yarn install`, or `bun install`) and verify `<webDir>/index.html` exists after building.
3. Commit changes on a feature branch (e.g. `storeduo/setup`) or open a pull request. Never force-push `main`.

### 7. One-time store & GitHub Secrets setup
- **Optional zero-cost iOS device test first:** Even before paying for the \$99/yr Apple Developer Program, the user can run **Actions → Store release → Run workflow** with `ios_lane: build-only` to get an unsigned `App-unsigned.ipa` artifact and sideload it onto their iPhone with AltStore + a free Apple ID.
- Walk the user through `references/store-setup.md` for App Store Connect and Google Play Console.
- Follow `references/secrets.md` to generate the Android upload keystore **outside the git repo** (e.g. `~/.storeduo/`) and upload all required secrets via `gh secret set`.
- **Never commit keystores, `.p8` keys, or service-account JSON to git, and never print secret values in terminal output.**
- Verify all secrets are present:
  ```sh
  npx storeduo secrets --check --json
  ```

### 8. Verify the first release build
1. For a brand-new Play app, run `gh workflow run storeduo.yml -f play_track=none -f ios_lane=signed-ipa` (or `ios_lane=build-only` if not enrolled in Apple Developer yet) to download the signed `app-release-aab` for Google Play's required first manual upload, and verify iOS signing without uploading.
2. Once the first Play upload is registered, run with `play_track=internal` and `ios_lane=testflight` (or push a `v1.0.0` tag).
3. Watch progress with `gh run watch`.
4. If a job fails, inspect `gh run view <run-id> --log-failed`, fix the root cause, and re-run until green.

Once merged and green, every future release is automatic via GitHub Actions — the user never needs to repeat setup.
