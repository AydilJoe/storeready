# Build plan: storeduo CLI + Agent Skill

For the coding agent picking this up. Read `CLAUDE.md` and `README.md` first, then `src/lib/*.ts` and `test/*.ts`. This plan supersedes `docs/plans/add-capacitor.md` and pivots storeduo from a Next.js GitHub-App website to a **CLI + Agent Skill** that any AI coding agent (Claude Code, Cursor, Codex, Antigravity, etc.) can run directly inside a user's existing web project.

Everything below was checked on **8 Dec 2026**; re-check any version number before pinning it.

## Why Skill + CLI (instead of web app or prompt-only)

1. **Any web project, any layout:** Vibe-coded apps come in Vite, Next.js, Astro, Nuxt, SvelteKit, plain HTML, monorepos, and non-JS static generators. A web UI has to stop when a repo doesn't match a strict template; an AI agent running locally can adapt the repo, fix blockers (static export, API separation, privacy policy, offline screen, native touches for Apple 4.2), run `<pm> install` directly, and commit the real lockfile.
2. **Deterministic CI files, zero YAML hallucination:** Mobile CI breaks on tiny details (Node 24 for Capacitor 9, Gradle/JDK versions, Xcode runner labels, iOS AppIcon alpha channels, Fastlane signing). The CLI generates the exact smoke-tested `.github/workflows/storeduo.yml`, `fastlane/Fastfile`, and `capacitor.config.json` from pure modules in `src/lib/`.
3. **One-time setup, automatic releases:** Once the agent finishes setup and GitHub Secrets are configured, every future release is automatic via GitHub Actions (`v*` tags by default, or push to `main` / release branch with `--trigger branch`).

### Rules that stay true

- `src/lib/` stays **pure** (no filesystem, no network, no `process.env`). All local I/O, `git`/`gh` calls, and argument parsing live in `src/cli/`.
- Generated workflows mirror tested runs. Pin `CAPACITOR_VERSION`, `CAPACITOR_ASSETS_VERSION`, `FASTLANE_VERSION`, and action versions; change them only after verifying in smoke builds.
- Never place user-supplied strings inside `${{ }}`; keep the build command single-line and validated (`validateOptions`).
- Never commit signing keys, `.p8` files, keystores, or service-account JSON into git, and never print secrets to stdout/logs.
- Zero (or minimal) runtime npm dependencies so `npx storeduo` starts fast and stays lean.

### Facts this plan relies on

| Fact | Source |
| --- | --- |
| Capacitor is at **9.1.1** (9.0.0 shipped 30 Nov 2026). `@capacitor/cli` 9 needs **Node >= 24**, 8 needs >= 22, 7 needs >= 20. | `npm view @capacitor/cli engines` |
| Capacitor 9 templates: Android AGP 9.4.1, Gradle 9.8.2, compileSdk/targetSdk 37, minSdk 26, `versionCode 1` / `versionName "1.0"`. iOS: Swift Package Manager (`App.xcodeproj`, no workspace) and CocoaPods, iOS 16. The Fastfile already handles both. | `@capacitor/cli@9.1.1` `assets/*.tar.gz` |
| `@capacitor/assets` 4.0.0 has **Easy Mode**: one `logo.png` (+ optional `logo-dark.png`) in `assets/` (or `resources/` via `--assetPath`) with `--iconBackgroundColor`, `--iconBackgroundColorDark`, `--splashBackgroundColor`, `--splashBackgroundColorDark`. | package README |
| Next.js static export cannot use: dynamic routes without `generateStaticParams()`, Route Handlers relying on `Request`, `cookies()`, `headers()`, rewrites/redirects/headers, middleware/proxy, ISR, default `next/image` loader, Draft Mode, Server Actions, Intercepting Routes, Cache Components. | Next.js static export docs |
| Apple guideline 4.2 rejects apps that are only a repackaged website; Google Play removes "webview spam". Native touches (splash screen, status bar, haptics, share, offline screen, back button) and real app UX matter. | Apple App Review Guidelines, Play spam policy |
| iOS AppIcon PNGs must be 1024x1024 with **no alpha channel** (PNG IHDR colour type 2, not 6). | App Store Connect requirements |

---

## Target repository layout

```text
.
├── package.json                 # bin: { "storeduo": "./dist/cli.js" }, files: ["dist", "skills", "README.md"]
├── src/
│   ├── lib/                     # Pure modules (no I/O)
│   │   ├── detect.ts            # RepoSnapshot -> Detection
│   │   ├── appkind.ts           # Classify web app & Next.js static-export scan
│   │   ├── capacitorize.ts      # Generate capacitor.config.json, package.json edits, copy script, next.config edit
│   │   ├── generate.ts          # Generate .github/workflows/storeduo.yml, fastlane/Fastfile, changelog
│   │   ├── review.ts            # Non-blocking App Store / Play review readiness checks
│   │   ├── png.ts               # Pure PNG signature + IHDR dimension & alpha validation
│   │   └── input.ts             # Option parsing & validation
│   └── cli/                     # Local I/O & CLI commands
│       ├── index.ts             # Entrypoint (shebang, arg parsing, exit codes)
│       ├── snapshot.ts          # Read local folder (--dir) into RepoSnapshot
│       ├── check.ts             # `storeduo check [--dir] [--json]`
│       ├── init.ts              # `storeduo init ... [--dry-run] [--json]`
│       ├── verify-icon.ts       # `storeduo verify-icon <path> [--json]`
│       └── secrets.ts           # `storeduo secrets [--check] [--json]`
├── skills/
│   └── storeduo/
│       ├── SKILL.md             # Agent playbook (works in Claude Code, Cursor, Codex, Antigravity)
│       └── references/
│           ├── store-setup.md   # One-time App Store Connect & Google Play Console checklist
│           ├── secrets.md       # Keystore / ASC key / Play JSON creation & `gh secret set` commands
│           └── frameworks.md    # Recipes for Next.js, Vite/Lovable/Bolt/v0, monorepos, non-JS static sites
├── scripts/
│   ├── emit-workflows.ts        # Emits workflow matrix for actionlint in CI
│   └── run-generated-steps.ts   # Executes generated workflow run: steps in smoke CI
├── test/                        # Vitest unit + CLI integration tests
├── tests/fixtures/apps/         # Real small fixture apps for smoke builds
└── .github/workflows/
    ├── ci.yml                   # Unit tests, typecheck, build, actionlint, CLI pack test
    └── smoke.yml                # Real Android .aab builds, iOS icon check, manual macOS build, weekly freshness
```

---

## Milestones, in order

Each milestone is one pull request with all checks green. Don't start the next until the last is merged.

| # | Milestone | Goal |
| --- | --- | --- |
| M0 | Strip Next.js & scaffold CLI package | Clean CLI-only repo with CI + `actionlint` |
| M1 | Universal web-app detection + store-review checks (`storeduo check`) | Classify any project and output structured JSON for agents |
| M2 | Pure Capacitor + flexible workflow generator (`tag` and `branch` triggers) | Generate Capacitor setup + CI for JS, non-JS, and monorepo apps |
| M3 | CLI commands (`init`, `verify-icon`, `secrets`) | Complete deterministic CLI toolkit for agents |
| M4 | Agent Skill (`skills/storeduo/SKILL.md` + references) | End-to-end playbook agents can follow on any repo |
| M5 | Smoke builds on real fixture apps | Prove the CLI's output builds real signed `.aab` & iOS apps |
| M6 | Packaging, npm release & weekly freshness checks | Ready for anyone to run `npx storeduo` and install the skill |

---

## M0. Strip Next.js & scaffold CLI package

### 0.1 Remove web-app-only code
- Delete `src/app/`, `next.config.ts`, `.env.example`, `src/lib/{config,current,github,seal,session,pr-body}.ts`, `test/{github,session,pr-body}.test.ts`.
- Remove `next`, `react`, `react-dom`, `@types/react`, `@types/react-dom` from `package.json`.
- Update `tsconfig.json` for a pure Node ESM CLI (`moduleResolution: "bundler"` or `"nodenext"`, `outDir: "dist"`, `rootDir: "src"`, no `next` plugin or `jsx`).
- Update `package.json`:
  - `"bin": { "storeduo": "./dist/cli/index.js" }`
  - `"files": ["dist", "skills", "README.md"]`
  - `"scripts"`: `build`, `typecheck`, `test`, `lint:workflows`.
  - Keep `engines.node >= 20.9`.

### 0.2 Local snapshot reader + minimal CLI skeleton
- `src/cli/snapshot.ts`: reads a local directory (`--dir`, default `.`) into `RepoSnapshot` (file listing, `package.json`, Capacitor config, framework configs, `assets/` or `resources/`, `fastlane/`, `.github/workflows/`). Skips `node_modules`, `.git`, `dist`, `build`, `.next`, `android`, `ios`.
- `src/cli/index.ts`: zero-dependency arg parser (Node's built-in `util.parseArgs`) with `--help`, `--version`, and `storeduo check [--dir <path>] [--json]` wired to existing `detect()`.

### 0.3 CI + workflow rule tests (`.github/workflows/ci.yml`)
- `npm ci` -> `npm test` -> `npm run typecheck` -> `npm run build` -> `actionlint` over all emitted workflow variants (`scripts/emit-workflows.ts`) -> `ruby -c` on `Fastfile` -> `npm pack --dry-run`.
- Update `CLAUDE.md`, `AGENTS.md`, and `README.md` to reflect the CLI + Skill architecture.

**Done when:** `npm test`, `npm run typecheck`, `npm run build`, and `node dist/cli/index.js check --json` pass locally and in CI, with zero Next.js/React references left.

---

## M1. Universal web-app detection + store-review checks

### 1.1 `src/lib/appkind.ts` (pure)
Called from `detect()`. Adds `kind`, `detectedWebDir`, `detectedBuildCommand`, and `serverBlockers` to `Detection`.

```ts
export type AppKind =
  | "capacitor"              // config + packages already present
  | "capacitor-config-only"  // config present, packages missing
  | "web-build"              // package.json + known static-output framework
  | "static-html"            // no package.json, has index.html
  | "custom-web"             // non-JS static generator (Hugo, Eleventy, Jekyll, etc.) or custom static build
  | "needs-server"           // requires a runtime server (Next.js SSR/API, Express, Django, Rails, Laravel, etc.)
  | "unknown";
```

Framework & `webDir` matrix:
- `vite` -> `build.outDir` from `vite.config.*` if string literal, else `dist`
- `react-scripts` -> `build`
- `@vue/cli-service` -> `dist`
- `@angular/core` + `angular.json` -> `outputPath` (+ `/browser` for `application` builder)
- `next` (static export possible) -> `out`
- `@sveltejs/kit` + `@sveltejs/adapter-static` -> `pages` option or `build` (other adapter -> `needs-server`)
- `astro` (`output !== "server"`) -> `dist`
- `nuxt` -> `.output/public`, build `<pm> run generate` or `npx nuxi generate`
- Non-JS static generators (`hugo.toml`/`config.toml` -> `public`, `_config.yml` Jekyll -> `_site`, `.eleventy.js` -> `_site`) -> `custom-web`
- Plain HTML (no `package.json`, `index.html` at root -> `www` via copy script; `index.html` in `public/`, `docs/`, `site/`, `www/` -> that folder) -> `static-html`

Next.js static-export scanner (at most 40 source files <= 100 KB under `app/`, `src/app/`, `pages/`, `src/pages/`):
- **Blockers (`needs-server`):** `pages/api/**`, `middleware.*` / `proxy.*`, `"use server"`, `cookies()` / `headers()` from `next/headers`, `draftMode`, `revalidatePath` / `revalidateTag`, numeric `export const revalidate`, `dynamic = 'force-dynamic'`, dynamic `[x]` `page.*` without `generateStaticParams`, `route.*` exporting non-`GET` or `GET(req)`, `cacheComponents` / `partialPrefetching`.
- **Warnings:** `rewrites`, `redirects`, or `headers` in `next.config.*`.
- Also flag non-JS server apps (`manage.py` / `requirements.txt` with django/flask/fastapi, `Gemfile` with rails, `composer.json` with laravel, `go.mod` with net/http server) as `needs-server` with a clear hint that the frontend must be exported statically and talk to a hosted API.

### 1.2 `src/lib/review.ts` (pure)
Non-blocking "Store review" warnings with plain guidance and guideline references (re-verify guideline numbers before shipping):
- **Website-only risk (Apple 4.2 / Google Play webview spam):** Suggest concrete native Capacitor plugins (`@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/haptics`, `@capacitor/share`, `@capacitor/app` for Android back button, `@capacitor/push-notifications`).
- **Privacy policy:** No route/file containing `privacy`.
- **Account deletion (Apple 5.1.1(v)):** Auth library detected (`@supabase/supabase-js` with `auth.`, `firebase/auth`, `next-auth`, `@clerk/*`, `@auth0/*`).
- **Payments:** `stripe`, `@stripe/*`, `@paypal/*`, `@lemonsqueezy/*` -> remind about Apple/Google IAP rules for digital goods vs. physical goods/services.
- **Offline handling:** No service worker and no offline page/handler.

**Done when:** Vitest covers every framework row, Next.js blocker, non-JS detection, and store-review rule; `storeduo check --json` outputs a clean, documented JSON schema.

---

## M2. Pure Capacitor + flexible workflow generator

### 2.1 `src/lib/capacitorize.ts` (pure)
Constants: `CAPACITOR_VERSION = "9.1.1"`, `CAPACITOR_ASSETS_VERSION = "4.0.0"` (re-check before pinning).

Generates/edits:
1. `capacitor.config.json`: `{ appId, appName, webDir }` (skip for `capacitor-config-only`).
2. `package.json`: `addCapacitorPackages(text, platforms)` adds `@capacitor/core`, `@capacitor/android` / `@capacitor/ios` to `dependencies`, and `@capacitor/cli`, `@capacitor/assets` to `devDependencies`. Preserves indentation, key order, trailing newline; never overwrites existing versions; adds `"version": "1.0.0"` only if missing.
3. No `package.json` (`static-html` / `custom-web`): creates minimal `package.json` (`private: true`, `version: "1.0.0"`, `scripts.build`, Capacitor deps). For root `index.html`, also adds `scripts/storeduo-copy-web.mjs` and appends `www/` to `.gitignore`.
4. `next.config.*`: `addStaticExport(name, text)` edits simple object-literal configs to add `output: "export"` and `images: { unoptimized: true }` (leaves complex configs untouched and reports the exact lines for the agent to apply).
5. Asset folder choice: `assets/` by default, or `resources/` if `assets/` already exists with non-icon files.

*(No `storeduo-lockfile.yml` needed — the agent runs `<pm> install` locally.)*

### 2.2 `src/lib/generate.ts` upgrades
- **Release trigger option (`trigger: "tag" | "branch"`, default `"tag"`):**
  - `tag`: runs on `push.tags: ["v*"]` and `workflow_dispatch`. Derives `versionName` from tag and `versionCode` / iOS build number from tag or `github.run_number`.
  - `branch`: runs on `push.branches: [releaseBranch]` (default `main`) and `workflow_dispatch`. Uses `package.json` version + `github.run_number` for monotonic `versionCode` / iOS build number, uploading to TestFlight and Google Play internal testing.
- **Package manager support:** `npm`, `pnpm`, `yarn`, `yarn-berry`, `bun` (`oven-sh/setup-bun` pinned, `bun install --frozen-lockfile`), and `none` (for non-JS static sites where Node is only used for `npx cap` and `buildCommand` runs a custom tool).
- **Subfolder / monorepo support (`subdir?: string`):** Sets `defaults.run.working-directory` (or step `working-directory`) when the web app lives in a subfolder (e.g. `apps/web`), while still writing `.github/workflows/storeduo.yml` at the git repo root.
- **Easy Mode `@capacitor/assets` step:** When an icon is configured, runs `npx --yes @capacitor/assets generate --<platform> --assetPath <dir> --iconBackgroundColor ...` with validated `#rrggbb` values.

### 2.3 `src/lib/png.ts` (pure)
Validates PNG signature, parses IHDR for `width`, `height`, and `colorType` (flagging alpha channel for iOS AppIcon).

**Done when:** Unit tests cover every generator path, `actionlint` passes on the full matrix (`tag` + `branch`, all package managers, monorepo `subdir`, icon colors), and generation is deterministic byte-for-byte.

---

## M3. CLI commands

All commands support `--json` for structured agent consumption and clear exit codes (`0` = ok, `1` = error/blockers, `2` = invalid arguments).

1. **`storeduo check [--dir <path>] [--json]`**
   - Scans the repo and returns `kind`, `framework`, `packageManager`, `suggested` options, `blockers`, `warnings`, `reviewFindings`, and `detectedFiles`.
2. **`storeduo init [options]`**
   - Flags: `--dir`, `--app-id`, `--app-name`, `--web-dir`, `--build-cmd`, `--platforms android,ios`, `--pm`, `--trigger tag|branch`, `--branch main`, `--icon <path>`, `--icon-bg`, `--splash-bg`, `--splash-dark`, `--play-lang`, `--dry-run`, `--force`, `--json`.
   - Validates all inputs (`parseOptions` + `validateOptions` + `validatePng` if `--icon` passed).
   - Writes `capacitor.config.json`, `package.json` update, `next.config.*` update (if simple), icon copied to `assets/logo.png` (or `resources/logo.png`), `.github/workflows/storeduo.yml` (at git root), `fastlane/Fastfile`, `fastlane/metadata/android/<lang>/changelogs/default.txt`.
   - Refuses to overwrite existing files unless `--force` is passed.
   - Prints/returns the list of written files and exact next commands (e.g. `npm install`, `npx cap sync`, `storeduo secrets --check`).
3. **`storeduo verify-icon <path> [--json]`**
   - Checks PNG signature, 1024x1024 dimensions, and alpha channel; exits non-zero if invalid.
4. **`storeduo secrets [--dir <path>] [--platforms android,ios] [--check] [--json]`**
   - Lists the exact GitHub Secrets required by the repo's workflow (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `APP_STORE_APPLE_ID`, etc.).
   - With `--check`: runs `gh secret list --json name` (if `gh` is installed and authenticated) and reports which secrets are set vs. missing. Never reads or prints secret values.

**Done when:** Integration tests run the compiled CLI against temp copies of fixture repos for every command and verify exit codes, JSON output, and written files.

---

## M4. Agent Skill (`skills/storeduo/`)

Design the skill so **any coding agent** (Claude Code, Cursor, Codex, Antigravity) can be pointed at a user's existing project and take them from zero to a working auto-deploy pipeline.

### 4.1 `skills/storeduo/SKILL.md`
YAML frontmatter (`name: storeduo`, clear trigger `description`) + tight, imperative workflow:
1. **Audit the project:** Run `npx storeduo check --json` (pass `--dir <subdir>` if the web app is in a monorepo subfolder).
2. **Fix blockers in code:**
   - If `needs-server`: explain what needs a server, and either convert simple cases (e.g. Next.js static export, switching to client-side calls against a hosted API) or confirm with the user before refactoring.
   - If `custom-web`: identify the static build command and output folder.
3. **Review store-readiness warnings:** Present `reviewFindings` (Apple 4.2, privacy policy, account deletion, payments, offline screen) and offer to implement quick wins (privacy policy page, offline fallback, `@capacitor/splash-screen` / `status-bar` / `haptics` / `app` back-button handling).
4. **Confirm app identity & release mode with the user:**
   - App name (<= 30 chars), App ID (`com.<owner>.<app>`, warn it cannot change after first upload), platforms (`android`, `ios`, or both), release trigger (`v*` tags recommended vs. auto-deploy on push to `main`), and app icon (1024x1024 PNG; validate with `npx storeduo verify-icon`).
5. **Generate files & verify locally:**
   - Run `npx storeduo init ...` (preview with `--dry-run` if user prefers).
   - Run `<pm> install` to update the real lockfile.
   - Run the web build (`<buildCommand>`) and confirm `index.html` exists in `webDir`.
   - Open a PR or commit on a setup branch (never force-push `main`).
6. **One-time store & GitHub Secrets setup:**
   - Walk the user through `references/store-setup.md` and `references/secrets.md`.
   - Help generate the Android upload keystore locally (outside the repo, e.g. `~/.storeduo/`) and upload secrets via `gh secret set` without printing secret values.
   - Run `npx storeduo secrets --check` until all required secrets are green.
7. **Verify the first release build:**
   - Trigger a release (`git tag v1.0.0 && git push --tags` or `gh workflow run storeduo.yml`), watch with `gh run watch`, and if anything fails, inspect `gh run view --log-failed` and fix it.

### 4.2 Bundled reference docs
- `skills/storeduo/references/store-setup.md`: Step-by-step App Store Connect (Apple Developer account, Bundle ID, App record, App Store Connect API Key) and Google Play Console (app creation, first manual `.aab` upload if required by Play, service account JSON, internal/closed testing track).
- `skills/storeduo/references/secrets.md`: Exact table of every secret name, how to generate/encode it, and safe `gh secret set` commands.
- `skills/storeduo/references/frameworks.md`: Concrete recipes for Vite (Lovable/Bolt/v0/Replit), Next.js static export, SvelteKit/Astro/Nuxt, monorepos (`--dir`), and plain HTML / non-JS static sites.

**Done when:** Skill frontmatter and file references are validated by a test (every referenced file exists, every secret in `secrets.md` matches the secrets read by `generate.ts`).

---

## M5. Smoke builds: prove it on real apps

The unit tests prove the CLI writes valid files. Smoke builds prove those files build real signed apps.

### Fixture apps (`tests/fixtures/apps/`)
- `vite-react` (Lovable-style Vite + React + Tailwind, npm)
- `pnpm-vite` (pnpm)
- `next-export` (App Router, two routes, `next/image`)
- `next-server` (API route + `"use server"` — must be classified `needs-server`)
- `plain-html` (`index.html` + `assets/img/` at root — tests `resources/` fallback + copy script)
- `capacitor9-ready` (already has Capacitor 9)
- `monorepo-web` (web app inside `apps/web/` — tests `--dir apps/web`)

### `.github/workflows/smoke.yml`
Runs on PRs touching `src/lib/**` or `src/cli/**`, weekly, and manually:
1. Copy each buildable fixture to a temp folder, `git init`.
2. Run `node dist/cli/index.js check --json` and `node dist/cli/index.js init ...`.
3. Run `<pm> install` locally (just as an agent does).
4. Run `scripts/run-generated-steps.ts --job android --until "Check the bundle is signed"` with a throwaway keystore generated via `keytool`.
5. Assert: `jarsigner -verify` passes, `versionCode` / `versionName` set, Android launcher icon != Capacitor default, iOS `AppIcon` PNGs have no alpha channel (IHDR colour type 2).
6. `next-export`: install debug APK on Android emulator (`reactivecircus/android-emulator-runner`), open nested route, reload, confirm no 404 (answers whether `trailingSlash: true` is required).
7. Manual macOS job: runs generated iOS steps + `xcodebuild ... -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build` (no Apple keys needed).

**Done when:** Every buildable fixture produces a signed `.aab` in CI, `next-server` is classified `needs-server`, and the iOS simulator build passes once by hand.

---

## M6. Packaging, release & freshness

- **npm package readiness:** Verify `npm pack` produces a clean tarball containing only `dist/`, `skills/`, `README.md`, `package.json`, and that `npx <tarball> --help` works in a clean temp directory with no `node_modules`.
- **Skill installation docs in `README.md`:** Document how to install the skill for Claude Code, Cursor, Codex, and Antigravity, plus standalone `npx storeduo` usage.
- **Weekly freshness job** (in `smoke.yml`): Compare `CAPACITOR_VERSION`, `CAPACITOR_ASSETS_VERSION`, `FASTLANE_VERSION`, and runner labels against latest releases and open a GitHub issue when a new **major** ships.
- **Dependabot** (weekly): `github-actions` and `npm`.
- **Branch protection on `main`:** Require `ci` (and `smoke` when triggered).

---

## Out of scope here

- The old Next.js web app, GitHub App OAuth, and Vercel deployment (removed in M0).
- Wrapping a live website URL (`server.url` — high Apple 4.2 rejection risk).
- Flutter and React Native.
- Hosted backend / database / telemetry (storeduo runs 100% locally).
- Automatically uploading store listing screenshots/descriptions (can be added later via Fastlane metadata).

## Working agreements

- One branch and one PR per milestone; commit messages explain why, not just what.
- `npm test`, `npm run typecheck`, `npm run build`, and `actionlint` pass before every push.
- When something in this plan turns out wrong during implementation, update this file in the same PR and note what changed.
