# storeduo

Ship a Capacitor app to the App Store and Google Play from GitHub, without a Mac.

Sign in with GitHub, pick a repo, and storeduo:

1. **Checks the app**: reads `package.json`, the Capacitor config and `next.config`, and says what to fix first (no app ID, a placeholder ID, Next.js without static export, a version the stores refuse, Yarn PnP).
2. **Opens a pull request** with a release workflow (`.github/workflows/storeduo.yml`), a fastlane `Fastfile` for iPhone signing, and the Play "What's new" text. The pull request lists the GitHub Secrets to add and the store steps left.
3. **Never touches the default branch** and keeps nothing: there is no database, and the GitHub token lives only in an encrypted, httpOnly cookie for at most 8 hours.

After merging, a `v*` tag (or **Actions → Store release → Run workflow**) builds a signed `.aab` and `.ipa` on the repo's own GitHub runners and uploads them to Google Play and TestFlight.

## Supported apps

Capacitor apps with `package.json` at the repo root, built with npm, pnpm or Yarn (not Plug'n'Play): Next.js with `output: 'export'`, Vite, React, Vue, Angular, or plain HTML.

## Run it locally

```sh
npm install
cp .env.example .env.local   # fill in, see "Register the GitHub App"
npm run dev                  # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests (vitest): generated files, detection, sessions, input checks, the pull-request flow against a fake GitHub |
| `npm run typecheck` | Route types + `tsc` (TypeScript 7) |
| `npm run build` | Production build |

## Register the GitHub App

storeduo signs people in as a GitHub App, so it only sees the repos they install it on.

**GitHub → Settings → Developer settings → GitHub Apps → New GitHub App** (or under an organization):

- **Homepage URL**: the site's address.
- **Callback URLs**: `https://<your-domain>/api/auth/callback` and, for development, `http://localhost:3000/api/auth/callback`.
- **Expire user authorization tokens**: on.
- **Request user authorization (OAuth) during installation**: **off**. Sign-in always goes through `/api/auth/login`, which sets and checks the `state` value.
- **Setup URL**: `https://<your-domain>/repos`, with **Redirect on update** on, so people come back to the repo list after installing.
- **Webhook**: untick **Active**. storeduo doesn't use webhooks.
- **Repository permissions**:
  - Contents: Read and write (commit to the `storeduo/setup` branch)
  - Pull requests: Read and write
  - Workflows: Read and write (add files under `.github/workflows/`)
  - Metadata: Read-only (required)
- **Where can this GitHub App be installed?**: Any account.

Then copy the **Client ID**, generate a **client secret**, and note the app's URL name (`https://github.com/apps/<slug>`) into the environment variables below.

Later phases will add **Secrets: Read and write** (saving store keys) and **Actions: Read and write** (starting and watching builds). Adding permissions later asks every installation to accept them, so add them when those features ship.

## Environment variables

| Name | |
| --- | --- |
| `GITHUB_APP_CLIENT_ID` | The GitHub App's Client ID |
| `GITHUB_APP_CLIENT_SECRET` | A client secret |
| `GITHUB_APP_SLUG` | The app's URL name |
| `SESSION_SECRET` | 32+ random characters (`openssl rand -base64 48`). Changing it signs everyone out. |
| `APP_URL` | Optional public origin, e.g. `https://your-domain.example`. Used for the origin check and the link in pull requests. |

## Deploy

Any Node host that runs Next.js 16. On Vercel: import the repo, set the variables above for Production (and Preview if you register a second app for previews), and deploy.

## How it works

| Where | What |
| --- | --- |
| `src/lib/generate.ts` | Pure: options → the files in the pull request. The browser preview and the server use the same code, and the server regenerates the files from the options rather than trusting the browser. |
| `src/lib/detect.ts` | Pure: a snapshot of a few repo files → findings and suggested options. |
| `src/lib/github.ts` | GitHub REST as the signed-in user: list installed repos, read the snapshot, commit on `storeduo/setup` with the Git Data API, open or update the pull request. |
| `src/lib/seal.ts`, `session.ts` | AES-256-GCM sealed cookies (Web Crypto), with the purpose bound as associated data so a state cookie can't pass as a session. |
| `src/app/api/` | Sign-in (`auth/login`, `auth/callback`, `auth/logout`) and `setup/pull-request`. Every POST checks the `Origin` header. |

## Roadmap

Next up: [Add Capacitor for me, store-review check, CI/CD and e2e](docs/plans/add-capacitor.md).

1. ~~Sign in, check the app, open the pull request~~ (this version)
2. Store keys: make the Android upload key in the browser and save every secret encrypted to the repo's public key, so storeduo's server only relays ciphertext.
3. Run and watch builds, and explain common failures in plain words.
4. A store checklist (bundle ID, app record, Play testing rule, review) with saved progress.
5. Agent access: the same checks and files as a Claude skill and an MCP server.

Backlog: Flutter, React Native without Expo, apps in a subfolder (monorepos).
