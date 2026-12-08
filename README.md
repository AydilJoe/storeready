# storeduo

**CLI + Agent Skill** to wrap any existing web app with Capacitor and ship it to the Apple App Store (TestFlight) and Google Play from GitHub Actions — without a Mac.

Give the `skills/storeduo` skill to your AI coding agent (Claude Code, Cursor, Codex, Antigravity, etc.) on any existing web project. The agent audits the repo, fixes blockers, runs `storeduo init` to generate the tested CI/Fastlane files, walks you through one-time store & GitHub Secrets setup, and leaves you with automatic releases on every future change.

## Quick start (CLI)

```sh
# 1. Audit any web app (or a monorepo subfolder with --dir apps/web)
npx storeduo check --json

# 2. Validate a 1024x1024 PNG app icon
npx storeduo verify-icon path/to/icon.png --ios

# 3. Generate Capacitor config + GitHub Actions workflow + Fastlane Fastfile
npx storeduo init \
  --app-id com.yourname.yourapp \
  --app-name "Your App" \
  --web-dir dist \
  --platforms android,ios \
  --trigger tag \
  --icon path/to/icon.png

# 4. Check which GitHub Secrets are still missing
npx storeduo secrets --check
```

### Release triggers
- `--trigger tag` *(default)*: builds and uploads on every `v*` tag (`git tag v1.0.0 && git push origin v1.0.0`) or manual **Actions → Store release → Run workflow**.
- `--trigger branch --branch main`: auto-deploys to Google Play **Internal testing** and **TestFlight** on every push to `main`.

## Install the Agent Skill

The skill lives in [`skills/storeduo/`](skills/storeduo/SKILL.md) and is included in the npm package (`npx storeduo skill-path` prints its path):

- **Claude Code / Cursor / Codex / Antigravity:** Copy or symlink `skills/storeduo` into your project or global skills directory (e.g. `.claude/skills/storeduo/` or `~/.claude/skills/storeduo/`).
- Once installed, ask your agent: *"Use the storeduo skill to turn this web app into an iOS and Android app with GitHub Actions auto-deploy."*

## Supported projects

- **Frameworks with static output:** Vite (React, Vue, Lovable, Bolt, v0, Replit), Next.js (`output: "export"`), Astro, Nuxt (`generate`), SvelteKit (`adapter-static`), Angular, Create React App, Vue CLI, Eleventy, Hugo, Jekyll, and plain HTML/CSS/JS.
- **Monorepos:** Pass `--dir apps/web` — the workflow is placed at the git root with `working-directory: apps/web`.
- **Package managers:** npm, pnpm, Yarn (v1 & Berry, excluding PnP), Bun, or custom non-JS builds.
- **Server-only apps (`needs-server`):** Next.js API routes/Server Actions/SSR, Django, Rails, Laravel, Express, etc. are detected with exact file blockers so your agent can separate the static frontend from the hosted API.

## Development

```sh
npm install
npm test            # vitest unit + CLI integration tests
npm run typecheck   # tsc --noEmit
npm run build       # compile src/ -> dist/
npm run lint:workflows
```

## Architecture

| Path | Role |
| --- | --- |
| `src/lib/` | Pure modules (no I/O): `detect.ts`, `appkind.ts`, `capacitorize.ts`, `generate.ts`, `review.ts`, `png.ts`, `input.ts` |
| `src/cli/` | Zero-dependency Node CLI (`check`, `init`, `verify-icon`, `secrets`, `skill-path`) |
| `skills/storeduo/` | Agent Skill (`SKILL.md` + `references/store-setup.md`, `secrets.md`, `frameworks.md`) |
| `tests/fixtures/apps/` | Small real fixture apps used by CLI tests and `.github/workflows/smoke.yml` |
