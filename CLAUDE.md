# CLAUDE.md

storeduo: a Next.js 16 site that adds a store release pipeline (GitHub Actions + fastlane) to a user's Capacitor repo through a pull request. See README.md for setup and architecture. Current work: `docs/plans/add-capacitor.md`.

## Rules

- `src/lib/generate.ts` and `src/lib/detect.ts` stay pure (no I/O, no Next.js imports): the browser, the server and later a CLI / skill / MCP server share them.
- The generated workflow mirrors the tested guide. Change runner labels, action versions or the fastlane version only after checking them against a real run, and keep `FASTLANE_VERSION` pinned.
- Never write to a user's default branch. All changes go on `storeduo/setup` as a pull request.
- No database and no stored tokens beyond the sealed session cookie. Never log tokens, cookies or request bodies.
- Anything from the browser is rebuilt field by field (`parseOptions`) and validated (`validateOptions`) before use. The build command is one line with no `${{`.
- Next.js 16: `params` / `searchParams` are Promises, `cookies()` is async, `PageProps<'/route'>` is a generated global (`npm run typecheck` runs `next typegen` first). Read `node_modules/next/dist/docs/` before using an API you're unsure of.

## Commands

```sh
npm test            # vitest
npm run typecheck   # next typegen && tsc --noEmit
npm run build
```

Run all three before pushing.
