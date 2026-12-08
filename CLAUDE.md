# CLAUDE.md

storeduo: a zero-dependency CLI (`npx storeduo`) and Agent Skill (`skills/storeduo/SKILL.md`) that wraps any web app with Capacitor and sets up automated GitHub Actions + Fastlane releases to Google Play and TestFlight. See `README.md` and `docs/plans/skill-and-cli.md`.

## Rules

- `src/lib/*` stays **pure** (no filesystem, no network, no `process.env`). All local I/O, `git`/`gh` calls, and CLI argument parsing live in `src/cli/`.
- Generated workflows mirror tested runs. Keep `CAPACITOR_VERSION`, `CAPACITOR_ASSETS_VERSION`, `FASTLANE_VERSION`, and action versions pinned; change them only after verifying in smoke builds.
- Never place user-supplied strings inside `${{ }}`; keep `buildCommand` single-line and validated (`validateOptions`).
- Never commit signing keys, `.p8` files, keystores, or service-account JSON into git, and never print secrets.
- Keep zero runtime npm dependencies so `npx storeduo` starts fast.

## Commands

```sh
npm test            # vitest
npm run typecheck   # tsc --noEmit
npm run build       # compile src/ -> dist/
```

Run all three before pushing.
