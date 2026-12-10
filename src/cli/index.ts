#!/usr/bin/env node
// storeduo CLI entrypoint. Zero runtime dependencies.

import { readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { runCheck } from "./check.js";
import { runInit } from "./init.js";
import { runInstallSkill, type AgentTarget } from "./install-skill.js";
import { runSecrets } from "./secrets.js";
import { runVerifyIcon } from "./verify-icon.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = resolve(__dirname, "..", "..");

function pkgVersion(): string {
  try {
    const raw = readFileSync(resolve(PKG_ROOT, "package.json"), "utf8");
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const HELP = `storeduo v${pkgVersion()} — Ship any Capacitor or Flutter app to the App Store and Google Play via GitHub Actions.

Usage:
  storeduo check [--dir <path>] [--json]
  storeduo init [options]
  storeduo verify-icon <path> [--ios] [--json]
  storeduo secrets [--dir <path>] [--platforms android,ios] [--check] [--json]
  storeduo install-skill [--global] [--agent claude|cursor|agents|all] [--dir <path>] [--json]
  storeduo skill-path

Init options:
  --dir <path>          App directory (default: ".")
  --app-id <id>         Reverse-domain app ID, e.g. com.yourname.yourapp
  --app-name <name>     App display name (1-30 characters)
  --web-dir <dir>       Built static output folder (e.g. dist, out, www)
  --build-cmd <cmd>     Single-line build command (e.g. "npm run build")
  --platforms <list>    Comma-separated: android,ios (default: android,ios)
  --pm <name>           Package manager: npm|pnpm|yarn|yarn-berry|bun|none
  --flutter-version <v> Pin Flutter SDK version in CI (default: .fvmrc or stable)
  --trigger <mode>      Release trigger: tag (default), cadence (Duitful-style), or branch
  --branch <name>       Release branch for cadence/branch triggers (default: main)
  --ci                  Also generate PR & main CI workflow (.github/workflows/storeduo-ci.yml)
  --icon <path>         Path to 1024x1024 PNG icon (copied to assets/ or resources/)
  --icon-bg <#rrggbb>   Icon background color (defaults to PWA manifest or #ffffff)
  --splash-bg <#rrggbb> Light splash background color (defaults to PWA manifest or #ffffff)
  --splash-dark <#hex>  Dark splash background color (default: #111111)
  --play-lang <lang>    Google Play language code (default: en-US)
  --dry-run             Preview files without writing
  --force               Overwrite existing generated files
  --json                Output machine-readable JSON
`;

export function main(argv: string[]): number {
  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") {
    console.log(HELP);
    return 0;
  }
  if (argv[0] === "-v" || argv[0] === "--version") {
    console.log(pkgVersion());
    return 0;
  }

  const [cmd, ...rest] = argv;

  try {
    switch (cmd) {
      case "check": {
        const { values } = parseArgs({
          args: rest,
          options: {
            dir: { type: "string", default: "." },
            json: { type: "boolean", default: false },
          },
          allowPositionals: true,
        });
        return runCheck({ dir: values.dir, json: values.json });
      }

      case "init": {
        const { values } = parseArgs({
          args: rest,
          options: {
            dir: { type: "string", default: "." },
            "app-id": { type: "string" },
            "app-name": { type: "string" },
            "web-dir": { type: "string" },
            "build-cmd": { type: "string" },
            platforms: { type: "string" },
            pm: { type: "string" },
            "flutter-version": { type: "string" },
            trigger: { type: "string" },
            branch: { type: "string" },
            ci: { type: "boolean", default: false },
            icon: { type: "string" },
            "icon-bg": { type: "string" },
            "splash-bg": { type: "string" },
            "splash-dark": { type: "string" },
            "play-lang": { type: "string" },
            "dry-run": { type: "boolean", default: false },
            force: { type: "boolean", default: false },
            json: { type: "boolean", default: false },
          },
          allowPositionals: false,
        });
        return runInit({
          dir: values.dir,
          appId: values["app-id"],
          appName: values["app-name"],
          webDir: values["web-dir"],
          buildCmd: values["build-cmd"],
          platforms: values.platforms,
          pm: values.pm,
          flutterVersion: values["flutter-version"],
          trigger: values.trigger,
          branch: values.branch,
          ci: values.ci,
          icon: values.icon,
          iconBg: values["icon-bg"],
          splashBg: values["splash-bg"],
          splashDark: values["splash-dark"],
          playLang: values["play-lang"],
          dryRun: values["dry-run"],
          force: values.force,
          json: values.json,
        });
      }

      case "verify-icon": {
        const { values, positionals } = parseArgs({
          args: rest,
          options: {
            ios: { type: "boolean", default: false },
            json: { type: "boolean", default: false },
          },
          allowPositionals: true,
        });
        const iconPath = positionals[0];
        if (!iconPath) {
          console.error("Usage: storeduo verify-icon <path> [--ios] [--json]");
          return 2;
        }
        return runVerifyIcon({ path: iconPath, ios: values.ios, json: values.json });
      }

      case "secrets": {
        const { values } = parseArgs({
          args: rest,
          options: {
            dir: { type: "string", default: "." },
            platforms: { type: "string" },
            check: { type: "boolean", default: false },
            json: { type: "boolean", default: false },
          },
          allowPositionals: false,
        });
        return runSecrets({
          dir: values.dir,
          platforms: values.platforms,
          check: values.check,
          json: values.json,
        });
      }

      case "install-skill": {
        const { values } = parseArgs({
          args: rest,
          options: {
            dir: { type: "string", default: "." },
            global: { type: "boolean", default: false },
            agent: { type: "string", default: "claude" },
            json: { type: "boolean", default: false },
          },
          allowPositionals: false,
        });
        return runInstallSkill({
          sourceDir: resolve(PKG_ROOT, "skills", "storeduo"),
          targetBaseDir: values.dir,
          global: values.global,
          agent: values.agent as AgentTarget,
          json: values.json,
        });
      }

      case "skill-path": {
        console.log(resolve(PKG_ROOT, "skills", "storeduo"));
        return 0;
      }

      default:
        console.error(`Unknown command: ${cmd}\nRun \`storeduo --help\` for usage.`);
        return 2;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Argument error: ${msg}`);
    return 2;
  }
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
  }
}

if (isDirectExecution()) {
  process.exitCode = main(process.argv.slice(2));
}
