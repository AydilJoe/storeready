# Framework Recipes for Capacitor Static Output

Capacitor bundles a static folder (`webDir`) containing `index.html`. Use these recipes when adapting existing projects.

## Vite / React / Vue / Lovable / Bolt / v0 / Replit
- Default `webDir`: `dist` (or `build.outDir` in `vite.config.*`).
- Build command: `<pm> run build`.
- If the app uses React Router with `BrowserRouter`, deep-link reloads inside the WebView work best with relative asset paths (`base: "./"` if needed) or `HashRouter` if nested reloads return 404.
- Ensure API calls use full `https://` URLs (not relative `/api/...` paths that assume a same-origin dev server).

## Next.js (Static Export)
1. In `next.config.*`, set:
   ```ts
   output: "export",
   images: { unoptimized: true },
   ```
   (`storeduo init` adds these automatically for plain object-literal configs.)
2. `webDir` is `out`.
3. Remove or move server-only features to a hosted backend:
   - `app/api/**` or `pages/api/**` route handlers -> host on Vercel/Cloudflare/Railway and call via `NEXT_PUBLIC_API_URL`.
   - `"use server"` actions -> replace with `fetch()` calls to your hosted API.
   - `middleware.*` / `proxy.*` -> move auth redirects to client-side guards.
   - Dynamic `[id]/page.tsx` routes -> either add `generateStaticParams()` or switch to query params (`/item?id=123`).

## SvelteKit
- Install `@sveltejs/adapter-static` and configure it in `svelte.config.js` with `fallback: 'index.html'` for SPA routing.
- `webDir` is `build` (or the configured `pages` folder).

## Astro
- Keep `output: "static"` (the default). `webDir` is `dist`.

## Nuxt
- Use `nuxt generate` (`<pm> run generate` or `npx nuxi generate`). `webDir` is `.output/public`.

## Angular
- `webDir` is `dist/<project>/browser` (with `@angular/build:application`) or `dist/<project>`.

## Plain HTML / CSS / JS
- If `index.html` is at the repo root, `storeduo init` creates `scripts/storeduo-copy-web.mjs`, sets `webDir` to `www`, and adds `www/` to `.gitignore`.
- If `index.html` is already in `public/`, `docs/`, `site/`, or `www/`, set `webDir` to that folder and `--build-cmd 'echo "No build step"'`.

## Monorepos (apps in a subfolder)
- Pass `--dir apps/web` to `storeduo check` and `storeduo init`.
- `storeduo init` places `.github/workflows/storeduo.yml` at the **git root** with `working-directory: apps/web`, and places `capacitor.config.json`, `fastlane/Fastfile`, and `package.json` updates inside `apps/web/`.

## Non-JS Static Generators (Hugo, Jekyll, Eleventy, Rust/WASM)
- `storeduo init` creates a minimal `package.json` for Capacitor and runs your custom `--build-cmd` (e.g. `hugo`, `bundle exec jekyll build`) before `npx cap sync`.
- Ensure the GitHub Actions workflow installs any non-Node build tool if required (or pre-installs it in the build command).

## Flutter (`pubspec.yaml` + `sdk: flutter`)
- `storeduo check` auto-detects Flutter projects, parses `pubspec.yaml` (`version: X.Y.Z+N`), reads Android `applicationId` and iOS `PRODUCT_BUNDLE_IDENTIFIER`, checks `android/app/build.gradle(.kts)` for `key.properties` release signing, and flags missing iOS `Info.plist` usage descriptions (`NSCameraUsageDescription`, `NSFaceIDUsageDescription`, etc.) for detected plugins.
- `storeduo init` skips Capacitor scaffolding, safely auto-patches standard Flutter `android/app/build.gradle(.kts)` files to load `android/key.properties` for release signing (adding `android/key.properties` to `.gitignore`), and emits Flutter GitHub Actions workflows (`subosito/flutter-action@v2`), optional PR CI (`flutter analyze`, `flutter test`, `flutter build apk --release`), and a Flutter `fastlane/Fastfile` targeting `ios/Runner.xcworkspace`.
- Pass `--flutter-version 3.29.0` (or commit `.fvmrc`) to pin a specific Flutter SDK version; otherwise CI uses the `stable` channel.
- Pass `--icon path/to/1024x1024.png` to validate and copy the icon and generate `flutter_launcher_icons.yaml`, then run `dart run flutter_launcher_icons` to update native icons.
- Uses the exact same 8 GitHub Secrets (5 Android + 3 iOS) and supports `ios_lane: build-only` (unsigned `Runner-unsigned.ipa` for free AltStore sideloading).

