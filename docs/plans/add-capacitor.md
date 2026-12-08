# Build plan: "Add Capacitor for me", store-review check, CI/CD and e2e tests

For the coding agent picking this up. Read `CLAUDE.md`, `AGENTS.md` and `README.md` first, then `src/lib/*.ts` and `test/*.ts`. Everything below was checked on **8 Dec 2026**; re-check any version number before you pin it.

## Where things stand

storeduo (the GitHub repo may still be named `storeready`) is a Next.js 16 site. Someone signs in with a GitHub App, picks a repo, sees findings, and storeduo opens a pull request on the `storeduo/setup` branch that adds:

- `.github/workflows/storeduo.yml`: builds a signed `.aab` (Google Play) and `.ipa` (TestFlight) on every `v*` tag
- `fastlane/Fastfile`: iPhone signing with an App Store Connect API key
- `fastlane/metadata/android/<lang>/changelogs/default.txt`

Today it **only works for repos that already have Capacitor.** A plain web app gets the blocker "Capacitor isn't set up yet" and the button stays off. Most vibe coders (Lovable, Bolt, v0, Replit, plain HTML) start there, which is what this plan fixes.

### Rules that stay true (from CLAUDE.md)

- `src/lib/generate.ts` and `src/lib/detect.ts` stay **pure**: no I/O, no Next.js imports. New logic goes in new pure modules beside them. A CLI, a Claude skill and an MCP server will share them later.
- Never write to a user's default branch. Everything goes on `storeduo/setup` as a pull request.
- No database. The only stored state is the sealed session cookie. Never log tokens, cookies or request bodies.
- Never trust the browser for file contents. The server re-reads the repo and regenerates every file from validated options (`parseOptions` + `validateOptions`).
- Next.js 16: `params` / `searchParams` are Promises, `cookies()` is async, `PageProps<'/route'>` is generated (`npm run typecheck` runs `next typegen`). Read `node_modules/next/dist/docs/` before using an API you're unsure of.
- Plain, short UI words. No jargon where a normal word works.

### Facts this plan relies on

| Fact | Source |
| --- | --- |
| Capacitor is at **9.1.1** (9.0.0 shipped 30 Nov 2026). `@capacitor/cli` 9 needs **Node ≥ 24**, 8 needs ≥ 22, 7 needs ≥ 20, and `bin/capacitor` exits with "[fatal] The Capacitor CLI requires NodeJS …" otherwise. storeduo already defaults to Node 24 and offers only accepted versions (`nodeVersionsFor` in `detect.ts`). | `npm view @capacitor/cli engines`, the CLI's `bin/capacitor` |
| Capacitor 9 templates: Android AGP 9.4.1, Gradle 9.8.2, compileSdk/targetSdk 37, minSdk 26, still `versionCode 1` / `versionName "1.0"` lines (the workflow's `sed` still matches). iOS: templates for Swift Package Manager (`App.xcodeproj`, no workspace) and CocoaPods, iOS 16. The Fastfile already handles both. | `@capacitor/cli@9.1.1` `assets/*.tar.gz` |
| `@capacitor/assets` 4.0.0 has **Easy Mode**: one `logo.png` (+ optional `logo-dark.png`) in `assets/` and `--iconBackgroundColor`, `--iconBackgroundColorDark`, `--splashBackgroundColor`, `--splashBackgroundColorDark`, `--logoSplashScale`, `--assetPath`. Custom mode uses `icon-only.png`, `icon-foreground.png`, `icon-background.png`, `splash.png`, `splash-dark.png`. | package README |
| Next.js static export can't use: dynamic routes without `generateStaticParams()` (or with `dynamicParams: true`), Route Handlers that rely on Request, cookies, rewrites, redirects, headers, Proxy (formerly middleware), ISR, `next/image` with the default loader, Draft Mode, Server Actions, Intercepting Routes, Cache Components. | `node_modules/next/dist/docs/app/guides/static-exports.md` |
| A workflow's `GITHUB_TOKEN` **can't push changes under `.github/workflows/`**, even with `contents: write`. It can push other files. Pushes made with `GITHUB_TOKEN` don't start new workflow runs. | GitHub community threads, GitHub docs on `GITHUB_TOKEN` |
| Lockfile-only installs: `npm install --package-lock-only`, `pnpm install --lockfile-only`, `yarn install --mode=update-lockfile` (Yarn 2+), `bun install --lockfile-only`. Yarn 1 has none (do a full `yarn install --ignore-scripts`). | each tool's docs |
| Vercel functions accept request bodies up to 4.5 MB. | Vercel limits |
| Apple guideline 4.2: an app needs features, content and UI beyond a repackaged website. Google Play removes "webview spam" (apps that are only a webview of a site). | Apple App Review Guidelines, Play spam policy |

## Milestones, in order

Each milestone is one pull request with all checks green. Don't start the next until the last is merged.

| # | Milestone | Why this order |
| --- | --- | --- |
| M0 | Test harness: mock GitHub + Playwright e2e + CI for what exists today | Every later change lands with e2e coverage, like Duitful's `npm run test:e2e` |
| M1 | Spike: prove the lockfile workflow on a throwaway repo | The whole feature depends on it |
| M2 | Detect what kind of web app a repo is | |
| M3 | Generate the Capacitor files (pure) | |
| M4 | UI + server route: "Make it a phone app" | |
| M5 | Smoke builds: prove generated output builds real apps | The real proof that it works |
| M6 | Store-review readiness check | |
| M7 | CD: Vercel, previews, dependency updates, freshness check | |

---

## M0. Test harness and CI (like Duitful)

Duitful's shape: one end-to-end suite (`npm run test:e2e`, Playwright, starts from a fresh profile), PR CI that is unsigned and secret-free, and tests that enforce the project's rules (manifest drift, function budget, links). storeduo gets the same.

### 0.1 Make GitHub's addresses configurable

- `src/lib/config.ts`: add `githubApiUrl` (env `GITHUB_API_URL`, default `https://api.github.com`) and `githubWebUrl` (env `GITHUB_WEB_URL`, default `https://github.com`). Only honour overrides when `NODE_ENV !== "production"` **or** `STOREDUO_E2E=1`, so a production deploy can't be pointed elsewhere by accident.
- `GitHub` class: take the API base URL in the constructor (keep the default).
- `api/auth/login` and `api/auth/callback`: build `/login/oauth/authorize` and `/login/oauth/access_token` from `githubWebUrl`.
- `installUrl()`: from `githubWebUrl`.

### 0.2 Mock GitHub (`tests/e2e/mock-github.ts`)

A small Node HTTP server, in memory, seeded from fixture repos (`tests/fixtures/apps/<name>/`, see M5). Implement exactly what storeduo calls, and answer **501 to anything else**: the suite fails on any 501, so a new API call can't slip in untested.

- `GET /login/oauth/authorize` → 302 to `redirect_uri?code=…&state=…`
- `POST /login/oauth/access_token` → `{ access_token, expires_in: 28800 }`
- `GET /user`, `GET /user/installations`, `GET /user/installations/:id/repositories`
- `GET /repos/:o/:r`, `GET /repos/:o/:r/contents/*` (dir listing + raw file), `GET /repos/:o/:r/git/trees/:sha?recursive=1` (needed from M2)
- `GET /repos/:o/:r/git/ref/heads/*`, `GET /repos/:o/:r/git/commits/:sha`, `POST git/blobs` (base64, from M4), `POST git/trees`, `POST git/commits`, `POST git/refs`, `PATCH git/refs/heads/*`, `GET/POST /repos/:o/:r/pulls`
- Records every write so tests can read back the committed tree and PR body.
- Switches per repo: read-only, empty, token expired (401), head moved since page load.

### 0.3 Playwright suite (`npm run test:e2e`)

- `@playwright/test` pinned in devDependencies. Runs `next build && next start` on a free port with `STOREDUO_E2E=1`, test GitHub App env values and the mock's URLs; the mock on another port.
- Flows for what exists today: sign in → repo list → a Capacitor-ready fixture → findings → change options → preview tabs → open PR → assert the committed files and PR body. Error paths: expired session sends you back through sign-in and returns to the same page; read-only repo; empty repo; CSRF (wrong `Origin` → 403); signed-out POST → 401.
- On every page: no horizontal overflow at **360 px**; keyboard-only path through the form; `@axe-core/playwright` with no serious or critical violations; light and dark colour schemes.
- Note: `next start` sets `NODE_ENV=production`, so cookies are `Secure`; Chromium accepts Secure cookies on `http://localhost`.

### 0.4 Rule tests (vitest), Duitful-style

- `actionlint` (download a pinned release binary in CI) over every generated workflow for a matrix of options: each platform combination, each package manager, committed or not, Capacitor added or not. A script `scripts/emit-workflows.ts` writes them to a temp folder.
- Every secret a generated workflow reads is listed in the PR body (exists for the current secrets, keep it as new ones appear).
- No user-supplied string is ever placed inside `${{ }}`, and the build command stays one line (exists, keep it).
- The release workflow's jobs run only on a `v*` tag or a manual run, never on a branch push (needed once M3 adds a branch-triggered workflow).
- `ruby -c` on the Fastfile (exists).

### 0.5 CI (`.github/workflows/ci.yml`)

On every PR and on `main`: `npm ci` → `npm test` → `npm run typecheck` → `npm run build` → actionlint → `npx playwright install --with-deps chromium` → `npm run test:e2e`. Upload the Playwright report on failure. No secrets in CI.

**Done when:** `npm run test:e2e` passes locally and in CI, and breaking any page at 360 px or adding an unmocked GitHub call fails it.

---

## M1. Spike: the lockfile workflow

Adding Capacitor means adding packages to `package.json`, and then the lockfile must change too, or `npm ci` / frozen installs fail. storeduo's server can't run `npm install`. The plan: the PR includes a tiny workflow that runs **only on the `storeduo/setup` branch**, regenerates the lockfile and pushes it to the same branch.

```yaml
# .github/workflows/storeduo-lockfile.yml (sketch)
name: storeduo lockfile
on:
  push:
    branches: ["storeduo/setup"]
permissions:
  contents: write
jobs:
  lockfile:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm install --package-lock-only --ignore-scripts --no-audit --no-fund
      - name: Commit the lockfile
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add -- package-lock.json
          git diff --cached --quiet || { git commit -m "Update the lockfile for Capacitor"; git push; }
```

It only touches the lockfile (never `.github/workflows/`), and `--ignore-scripts` keeps install scripts from running. After merging, it stays dormant, because the branch is gone. The PR body says it can be deleted.

On a throwaway repo, prove each of these and write the answers into this file:

1. Creating `storeduo/setup` through the REST API (`POST git/refs`) fires `push`, and the workflow in that commit runs.
2. With the repo's default "Read repository contents" workflow permission, the job-level `permissions: contents: write` still lets the push through. Note which org settings block it.
3. The pushed commit doesn't start new runs (no loop), and the PR shows it.
4. For npm, pnpm, Yarn 1, Yarn 2+ and Bun: the regenerated lockfile is accepted by the release workflow's frozen install. Lovable repos often hold **both** `package-lock.json` and `bun.lockb`; decide which one wins (and whether to offer a choice).
5. When it can't run (Actions off, branch rules), the fallback is clear: the PR body tells the user to run `npm install` and commit the lockfile.

**Done when:** all five are answered here, with a link to the run. If 1–3 fail, stop and report back; the alternative is installing Capacitor at build time without touching `package.json`, which is worse (local `npx cap` wouldn't work).

---

## M2. Detect what kind of web app it is

New pure module `src/lib/appkind.ts`, called from `detect()`. Add `kind` and `plan` to `Detection`.

```ts
export type AppKind =
  | "capacitor"              // config + packages: today's path
  | "capacitor-config-only"  // config, packages missing: keep their config, add packages
  | "web-build"              // package.json + a framework with static output
  | "static-html"            // no package.json, an index.html
  | "needs-server"           // needs its own server: can't become an app as-is
  | "unknown";
```

### Where the built files go (`webDir`)

| Signal | webDir | Build command |
| --- | --- | --- |
| `vite` (and no meta-framework below) | `build.outDir` from `vite.config.{ts,js,mjs,mts}` if a plain string literal, else `dist` | `<pm> run build` |
| `react-scripts` | `build` | same |
| `@vue/cli-service` | `dist` | same |
| `@angular/core` + `angular.json` | the default project's `architect.build.options.outputPath`; it may be a string or `{ base, browser }`. With the `application` builder (`@angular/build:application` or `@angular-devkit/build-angular:application`) add `/browser` (or the object's `browser` value) | same |
| `next`, static export possible (below) | `out` | same |
| `@sveltejs/kit` + `@sveltejs/adapter-static` | `pages` option from `svelte.config.js`, default `build`. Any other adapter → `needs-server` | same |
| `astro`, `output` not `"server"` | `dist` | same |
| `nuxt` | `.output/public` | `<pm> run generate` if that script exists, else `npx nuxi generate` |
| No package.json, `index.html` at the root | `www` (copied by a script, see M3) | `node scripts/storeduo-copy-web.mjs` |
| No package.json, `index.html` in `public/`, `docs/`, `site/` or `www/` | that folder | `echo "No build step"` |

Extend `snapshotRepo` to read only what this needs: the configs above, and one recursive tree listing (`GET git/trees/:sha?recursive=1`; if `truncated`, say so in a finding).

### Can this Next.js app be exported?

From the tree, then from at most **40** source files (≤ 100 KB each) under `app/`, `src/app/`, `pages/`, `src/pages/`:

- **Blocker** (kind `needs-server`, list each file found): `pages/api/**`; `middleware.*` or `proxy.*` at the root or in `src/`; any `"use server"`; `cookies()` or `headers()` from `next/headers`; `draftMode`; `revalidatePath` / `revalidateTag`; `export const revalidate` with a number; `dynamic = 'force-dynamic'`; a dynamic segment `[x]` whose `page` has no `generateStaticParams`; a `route.*` that exports anything but `GET`, or whose `GET` takes a request argument; `cacheComponents` or `partialPrefetching` in next.config.
- **Warning:** `rewrites`, `redirects` or `headers` in next.config ("These don't run inside the app").
- Say "Checked 40 of 212 files" when capped, so nobody mistakes a partial scan for a clean one.
- Other `needs-server` signals: `express`, `fastify`, `koa`, `hono` or `@nestjs/core` with no static build; Remix or React Router framework mode with a server build; Astro `output: "server"`; SvelteKit with a non-static adapter; Nuxt with `ssr: true` and no `generate` script.

**needs-server card text** (keep it this plain): "This app needs its own server (found: `app/api/users/route.ts`, …). A phone app can't run that part. Move it to a hosted backend such as Supabase or Firebase, or your own server, and keep the pages static. Then check again." No "wrap the live website" option in this plan: it is the most-rejected kind of app under Apple 4.2.

**Done when:** vitest covers every row of both tables with small snapshots, and each M5 fixture is classified correctly.

---

## M3. Generate the Capacitor files (pure)

New pure module `src/lib/capacitorize.ts`. `generateFiles` gains a context argument with the original texts it edits; the server fetches them itself (M4).

```ts
export const CAPACITOR_VERSION = "9.1.1";        // re-check before pinning
export const CAPACITOR_ASSETS_VERSION = "4.0.0";

export interface CapacitorChoices {              // from the form, validated
  appId: string;        // APP_ID_RE; not com.example* / io.ionic.starter
  appName: string;      // 1–30 characters (the App Store name limit), no control characters
  webDir: string;       // relative, no "..", no leading "/", not "." or ""
  iconBackground: string;        // #rrggbb
  splashBackground: string;      // #rrggbb
  splashBackgroundDark: string;  // #rrggbb
}

export type GeneratedFile =
  | { path: string; content: string }            // UTF-8
  | { path: string; base64: string };            // binary (the logo)
```

What the PR adds, by kind:

1. **`capacitor.config.json`** (new, never `.ts`, so it needs no TypeScript setup): `{ "appId", "appName", "webDir" }`, 2-space JSON, trailing newline. Skip it for `capacitor-config-only`.
2. **`package.json` edit** `addCapacitorPackages(text, platforms)`:
   - `dependencies`: `@capacitor/core`, plus `@capacitor/android` and/or `@capacitor/ios` for the platforms picked, all at `^CAPACITOR_VERSION`. `devDependencies`: `@capacitor/cli` (`^CAPACITOR_VERSION`), `@capacitor/assets` (`^CAPACITOR_ASSETS_VERSION`).
   - Keep their indentation (read it from the first indented line), key order and trailing newline. Sort only the dependency objects you touched, which is what npm would do. Never change a version they already have.
   - No `version` → add `"version": "1.0.0"`. A version the stores refuse stays a blocker; never rewrite theirs.
   - Property tests: random formatting in, valid JSON out, every original key and value unchanged.
3. **No package.json** (`static-html`): create one `{ name, version: "1.0.0", private: true, scripts: { build }, dependencies, devDependencies }` (name from the repo, made npm-safe). For a root `index.html`, also add `scripts/storeduo-copy-web.mjs`, which empties `www/` and copies the site into it, skipping `.git`, `.github`, `node_modules`, `www`, `android`, `ios`, `fastlane`, `scripts`, `package.json`, `package-lock.json`, `capacitor.config.json`, the icon folder, and dot-files. Add `www/` to `.gitignore` (create or append; never reorder). Unit-test the script against a temp folder.
4. **Next.js** `addStaticExport(name, text)`: edit only these shapes: `const nextConfig: NextConfig = {`, `const nextConfig = {`, `module.exports = {`, `export default {`. Insert `output: "export",` and, if there is no `images` key, `images: { unoptimized: true },`. Anything else (functions, plugins wrapping the object, an existing `images` object) → no edit; a blocker shows the two lines to add by hand. M5 also checks whether a nested route survives a reload in the Android WebView; if not, add `trailingSlash: true` here.
5. **Logo** `assets/logo.png` via Easy Mode. If `assets/` exists, isn't storeduo's and has no icon files (a website's own `assets/` folder is common), use `resources/` instead, and pass `--assetPath` in the workflow. Never overwrite an existing icon file.
6. **`.github/workflows/storeduo-lockfile.yml`**, as proven in M1, for the detected package manager. Only when `package.json` changed.
7. **Release workflow** changes in `generate.ts`:
   - Asset step for an Easy Mode logo: `npx --yes @capacitor/assets generate --<platform> --assetPath <dir> --iconBackgroundColor <c> --iconBackgroundColorDark <c> --splashBackgroundColor <c> --splashBackgroundColorDark <c>`. Colours are validated `#rrggbb`, so they're safe in YAML and shell.
   - Add `bun` to `PackageManager` (`oven-sh/setup-bun` pinned, `bun install --frozen-lockfile`); `npx cap …` still runs on Node.
8. **PR body** (`pr-body.ts`): what was added and why, in plain words; "Your app ID can never change after the first upload"; the lockfile check and its fallback; that their own CI may show a failure from the first commit until the lockfile commit lands (pushes by `GITHUB_TOKEN` don't re-run checks); a short note on Apple 4.2 linking to M6's findings.

**Done when:** unit tests cover each file per kind, actionlint passes on every new workflow variant, and generating twice from the same input gives identical bytes.

---

## M4. UI and server route: "Make it a phone app"

### Repo page

For `web-build`, `static-html` and `capacitor-config-only`, show a section above "Set up the release":

- Heading "Make it a phone app", one line: "storeduo adds Capacitor in the same pull request. Your website keeps working as before."
- **App name**: default from `package.json` `name` or the repo name, in title case. ≤ 30 characters, with a live count.
- **App ID**: default `com.<owner>.<repo>`, lower-cased, with anything not `[a-z0-9_]` removed and a leading digit prefixed with `app`. Validate as you type. Hint: "Both stores tie the app to this ID for good."
- **Build folder** (webDir): pre-filled from M2, editable, validated.
- **Icon**: file input (PNG or JPEG). In the browser: refuse non-square images unless "Add background around it" is ticked; scale to exactly 1024 × 1024 on a canvas; re-encode as PNG; show it as an iPhone rounded square and an Android circle; three colour pickers (icon background, splash, splash dark). Skippable, with the warning "Without an icon the app ships with Capacitor's placeholder icon."
- The file preview gains the new files. Show `package.json` as a diff of only the changed lines, and the logo as an image.
- `needs-server`: the blocker card from M2, button off.

### `POST /api/setup/pull-request`

- Body adds `baseSha` (the default branch head the page was built from), `capacitor` (`CapacitorChoices`) and `logo` (base64 PNG).
- The server re-reads the repo at the current head. If head ≠ `baseSha` → 409: "The repo changed since you opened this page. Reload to check it again." Then it re-runs detection itself, and the kind comes from there, never from the browser.
- Logo: ≤ 2 MB decoded (well under Vercel's 4.5 MB body limit); PNG signature check; IHDR width = height = 1024. New pure `src/lib/png.ts` with tests (bad signature, wrong size, truncated file).
- `openSetupPullRequest`: binary files go through `POST git/blobs` (`encoding: base64`) and into the tree by `sha`.
- Unknown fields are dropped (`parseOptions` style), and every string is length-capped.

**Done when:** e2e drives each fixture kind end to end against the mock (app ID typing, icon upload from a fixture PNG, open PR) and asserts the committed tree byte for byte, including the logo's size.

---

## M5. Smoke builds: prove it on real apps

The unit tests and e2e prove storeduo writes the right files. This proves those files build.

### Fixture apps (`tests/fixtures/apps/`)

Small, real, committed (no secrets, no personal data):

- `vite-react`: shaped like a Lovable app (Vite + React + Tailwind, `package-lock.json`, plus a `bun.lockb` variant)
- `next-export`: App Router, two routes, `next/image`
- `next-server`: has `app/api/x/route.ts` with `POST` and a `"use server"` action (must be refused)
- `plain-html`: `index.html` + `css/` + `assets/img/` at the root (tests the `resources/` fallback)
- `capacitor9-ready`: Capacitor 9 already set up (today's path)
- `pnpm-vite`: same as `vite-react` with pnpm

### `.github/workflows/smoke.yml`

Runs on PRs that touch `src/lib/**`, weekly, and by hand. Matrix over the fixtures except `next-server`:

1. Copy the fixture to a temp folder, `git init`, and apply storeduo's generated files with `scripts/apply-fixture.ts` (the same pure functions the site uses).
2. Run the lockfile command from the generated `storeduo-lockfile.yml`.
3. **Run the generated workflow's own steps**: `scripts/run-generated-steps.ts --job android --until "Check the bundle is signed"` parses the generated YAML and runs its `run:` steps in order (the smoke job does `setup-node` / `setup-java` itself), so what's tested is exactly what users get. Signing uses a throwaway keystore made with `keytool` in the job. Nothing is uploaded.
4. Checks: `jarsigner -verify` passes; `versionCode` / `versionName` were set; the Android launcher icon isn't Capacitor's default (compare against a hash of the default `ic_launcher_foreground`); generate the iOS assets on Linux and check that `AppIcon` PNGs have no alpha channel (IHDR colour type 2, not 6), which App Store Connect requires.
5. `next-export` only: install the debug APK on an Android emulator (`reactivecircus/android-emulator-runner`, pinned), open a nested route, reload, and check it isn't a 404. This answers the `trailingSlash` question from M3.
6. By hand only (macOS minutes cost more on private repos): an `ios` job on the same runner label the generated workflow uses, running the generated iOS steps up to the Fastfile, then `xcodebuild -project ios/App/App.xcodeproj -scheme App -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build`. This needs no Apple keys.

**Done when:** every fixture produces a signed `.aab` in CI, and the iOS simulator build passes once by hand.

---

## M6. Store-review readiness

New pure `src/lib/review.ts`: findings in their own "Store review" group, **warnings only, never blockers**, each with one plain sentence and a link to the rule.

| Check | How | Says |
| --- | --- | --- |
| Website-only risk | always, for `web-build` / `static-html` | Apple 4.2 and Google's webview-spam rule in one paragraph, plus native touches that help: splash screen, status bar, share sheet, haptics, push notifications, Android back button (`@capacitor/splash-screen`, `status-bar`, `share`, `haptics`, `push-notifications`, `app`). Suggest them; don't add them in this plan. |
| Privacy policy | no route, page or file with "privacy" in its path | "Both stores ask for a privacy policy link." |
| Account deletion | an auth library (`@supabase/supabase-js` with `auth.` calls, `firebase/auth`, `next-auth`, `@clerk/*`, `@auth0/*`) | "If people can sign up, Apple requires a way to delete the account inside the app (guideline 5.1.1(v))." |
| Payments | `stripe`, `@stripe/*`, `@paypal/*`, `@lemonsqueezy/*` | "Digital goods sold in the app must use Apple's and Google's in-app purchase. Physical goods and services may use your own checkout." |
| Offline | no service worker and no offline page | "Show a friendly screen when there's no connection, rather than a blank page." |

Re-check each guideline number against Apple's and Google's current pages before shipping, and write the date you checked into the code comment.

**Done when:** unit tests per rule, e2e shows the group for `vite-react`, and no check ever disables the button.

---

## M7. CD and keeping it fresh

- **Vercel Git integration**: production from `main`; a preview per PR. Previews have no GitHub App, so instead of a 500 the sign-in routes show "Sign-in is off on preview deployments" (catch `ConfigError` in the routes, answer 503 with that page).
- **Branch protection on `main`**: require `ci` (and `smoke` when it ran). No direct pushes.
- **Dependabot** (weekly): `github-actions` and `npm` for storeduo itself.
- **Freshness job** (weekly, inside `smoke.yml`): compare `CAPACITOR_VERSION`, `CAPACITOR_ASSETS_VERSION`, `FASTLANE_VERSION` and the runner label with the latest releases, and open an issue when a new **major** appears. This is the same idea as Duitful's e2e failing a year before its holiday table runs out, without putting network calls in PR CI. A Capacitor major usually changes the Node, Java or Xcode minimum (Capacitor 9 needed Node 24).
- **README**: document `npm run test:e2e`, the fixtures and the smoke workflow.

---

## Out of scope here

Saving store keys (phase 2), starting and watching builds (phase 3), the store checklist (phase 4), the skill / MCP server, wrapping a live website (`server.url`), Flutter, React Native, monorepos, and adding native plugins automatically.

## Working agreements

- One branch and one PR per milestone; commit messages say why, not just what.
- `npm test`, `npm run typecheck`, `npm run build` and `npm run test:e2e` pass before every push.
- When something in this plan turns out wrong, fix the plan in the same PR and say what changed.
- Ask before changing any of the Rules at the top.
