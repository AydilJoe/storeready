# storeduo

**CLI + Agent Skill** to ship **Flutter** apps and **Capacitor**-wrapped web apps/PWAs to the Apple App Store (TestFlight) and Google Play from GitHub Actions — without a Mac.

Give [`skills/storeduo/`](skills/storeduo/SKILL.md) to your AI coding agent (Claude Code, Cursor, Codex, Antigravity, etc.) on any Flutter or web project. Once set up, every future release builds, signs, and uploads automatically on GitHub Actions.

## How it works

1. **Audit:** `storeduo check --json` classifies your project (`flutter`, `capacitor`, `web-build`, `static-html`, etc.), checks for blockers (Gradle signing, missing version, Next.js API routes / Server Actions), and flags App Store & Google Play review items (iOS usage descriptions, privacy policy, account deletion, IAP).
2. **Configure & generate:** `storeduo init` generates smoke-tested `.github/workflows/storeduo.yml`, optional PR CI (`.github/workflows/storeduo-ci.yml`), `fastlane/Fastfile`, and Play release notes — plus Capacitor scaffolding for web apps or Android `key.properties` signing & `flutter_launcher_icons.yaml` for Flutter apps.
3. **One-time store & secrets setup:** Your agent guides you through App Store Connect, Google Play Console, and uploading the required GitHub Secrets via `gh secret set`, verified with `storeduo secrets --check`.
4. **Auto-deploy forever:** Push a `v*` tag (or use `--trigger cadence` / `--trigger branch`) and GitHub Actions builds and uploads signed `.aab` and `.ipa` releases automatically.

---

## Use with an AI coding agent (recommended)

Installing the skill gives you the **`/storeduo` slash command** directly inside Claude Code, Cursor, Codex, and Antigravity:

| Slash command | Action |
| --- | --- |
| `/storeduo` | Full guided setup (audit → fix blockers → Capacitor → GitHub Actions → secrets → first release) |
| `/storeduo check` | Audit the current web project and check App Store / Google Play review readiness |
| `/storeduo init` | Confirm App Name, App ID, platforms, trigger & icon, then generate Capacitor + GitHub Actions files |
| `/storeduo secrets` | Walk through App Store Connect / Play Console setup, set GitHub Secrets, and verify the first build |

### Install the skill

**Option A — `npx skills` (recommended):**
```sh
npx skills add AydilJoe/storeready
```

**Option B — Using the `storeduo` CLI:**
```sh
npx storeduo install-skill --global --agent all   # installs to ~/.claude, ~/.cursor, ~/.agents
```

**Option C — Copy manually from this repo:**
```sh
git clone --depth 1 https://github.com/AydilJoe/storeready.git /tmp/storeduo
cp -R /tmp/storeduo/skills/storeduo .claude/skills/storeduo   # or ~/.claude/skills/storeduo
```

---

## Install & run the CLI

Requires **Node.js >= 20.9**. Zero runtime dependencies.

```sh
# Once published on npm:
npx storeduo --help

# Or install directly from this repo:
git clone https://github.com/AydilJoe/storeready.git
cd storeready
npm install && npm run build && npm link
storeduo --help
```

### Quick start

```sh
# 1. Audit any web app (pass --dir apps/web for a monorepo)
storeduo check --json

# 2. Validate a 1024x1024 PNG app icon
storeduo verify-icon path/to/icon.png --ios

# 3. Generate Capacitor config + GitHub Actions workflow + Fastlane Fastfile
storeduo init \
  --app-id com.yourname.yourapp \
  --app-name "Your App" \
  --web-dir dist \
  --platforms android,ios \
  --trigger tag \
  --icon path/to/icon.png

# 4. Install Capacitor & update your lockfile
npm install

# 5. Verify GitHub Secrets are configured
storeduo secrets --check
```

### CLI reference

| Command | What it does |
| --- | --- |
| `storeduo check [--dir <path>] [--json]` | Scans the project, classifies framework & `webDir`, reports blockers and store-review warnings |
| `storeduo init [options]` | Writes `capacitor.config.json`, `package.json` updates, `.github/workflows/storeduo.yml`, `fastlane/Fastfile`, and Play changelog |
| `storeduo verify-icon <path> [--ios] [--json]` | Checks PNG signature, 1024×1024 dimensions, and alpha channel (iOS App Store rejects transparent AppIcons) |
| `storeduo secrets [--dir <path>] [--platforms android,ios] [--check] [--json]` | Lists required GitHub Secrets; `--check` verifies which are configured via `gh secret list` (never reads values) |
| `storeduo install-skill [--global] [--agent claude\|cursor\|agents\|all]` | Installs the `/storeduo` skill into `.claude/skills`, `.cursor/skills`, and/or `.agents/skills` |
| `storeduo skill-path` | Prints the path to the bundled `skills/storeduo/` directory |

#### Key `storeduo init` options
- `--dir <path>`: Target app directory (default `.`). For monorepos (e.g. `--dir apps/web`), `.github/workflows/storeduo.yml` is written at the git root with `working-directory: apps/web`.
- `--trigger tag | cadence | branch`:
  - `tag` *(default)*: releases on `v*` tags (`git tag v1.0.0 && git push origin v1.0.0`) or manual **Actions → Store release → Run workflow**.
  - `cadence` *(Duitful-style)*: minor version bumps on `--branch` ship immediately, patch bumps batch into a weekly Tuesday release, `v*` tags ship on demand, and releases auto-tag `v<version>` so nothing ships twice.
  - `branch`: auto-deploys on every push to `--branch <name>` (default `main`) to **Google Play Internal testing** and **TestFlight**.
- `--ci`: Also generates `.github/workflows/storeduo-ci.yml` to verify web and Android release builds on every pull request and push to the release branch.
- `--platforms android,ios`: Target `android`, `ios`, or both (default `android,ios`). Manual iOS runs support `build-only` (unsigned IPA for free AltStore sideloading — no Apple Developer account needed), `signed-ipa` (no upload), and `testflight`.
- `--icon <path>`: Copies a validated 1024×1024 PNG to `assets/logo.png` (or `resources/logo.png` if `assets/` already holds website files), auto-fills light background colors from your PWA manifest (`manifest.webmanifest` / `manifest.json`) when present, and adds a CI guard against shipping Capacitor's placeholder icon.
- `--build-cmd "<cmd>"` & `--web-dir <dir>`: Override auto-detection for any custom or non-JS static build.
- `--dry-run`, `--force`, `--json`: Preview changes, overwrite existing files, or emit machine-readable JSON.

---

## Required GitHub Secrets

Run `storeduo secrets --check` to see which secrets your workflow needs. See [`skills/storeduo/references/secrets.md`](skills/storeduo/references/secrets.md) and [`skills/storeduo/references/store-setup.md`](skills/storeduo/references/store-setup.md) for step-by-step setup instructions.

| Platform | Secrets |
| --- | --- |
| **Android** (5) | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `PLAY_SERVICE_ACCOUNT_JSON` |
| **iOS** (3) | `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` |

---

## Supported projects

- **Flutter:** Native Dart/Flutter apps (`pubspec.yaml` with `sdk: flutter`) — auto-detects Android `applicationId`, iOS bundle ID, `.fvmrc` Flutter version, Gradle `key.properties` release signing, and iOS `Info.plist` usage descriptions.
- **Web frameworks with static output (Capacitor):** Vite (React, Vue, Lovable, Bolt, v0, Replit), Next.js (`output: "export"`), Astro, Nuxt (`generate`), SvelteKit (`adapter-static`), Angular, Create React App, Vue CLI, Eleventy, Hugo, Jekyll, and plain HTML/CSS/JS.
- **Monorepos:** Supported via `--dir <subdir>`.
- **Package managers:** npm, pnpm, Yarn (v1 & Berry, excluding Plug'n'Play), Bun, or custom non-JS builds (`--pm none`).
- **Server-only apps (`needs-server`):** Next.js API routes / Server Actions / middleware / SSR, Django, Rails, Laravel, Express, Fastify, etc. are detected with exact file blockers so your agent can point the static frontend at a hosted backend.

---

## Development & CI

```sh
npm install
npm test                # vitest unit + CLI integration + Skill integrity tests
npm run typecheck       # tsc --noEmit
npm run build           # compile src/ -> dist/
npm run lint:workflows  # emit generated workflow variants for actionlint
```

CI (`.github/workflows/ci.yml`) runs tests, typecheck, build, `actionlint` over all emitted workflow variants, and a clean `npm pack` tarball smoke test. Smoke builds (`.github/workflows/smoke.yml`) run the compiled CLI against real fixture apps (`vite-react`, `plain-html`, `monorepo-web`) and verify signed `.aab` bundles with `jarsigner -verify`.

| Path | Role |
| --- | --- |
| `src/lib/` | Pure modules (no I/O): `detect.ts`, `appkind.ts`, `flutter.ts`, `capacitorize.ts`, `generate.ts`, `review.ts`, `png.ts`, `input.ts` |
| `src/cli/` | Zero-dependency Node CLI (`check`, `init`, `verify-icon`, `secrets`, `skill-path`) |
| `skills/storeduo/` | Agent Skill (`SKILL.md` + `references/store-setup.md`, `secrets.md`, `frameworks.md`) |
| `tests/fixtures/apps/` | Small real fixture apps used by CLI tests and `.github/workflows/smoke.yml` |
