// `storeduo secrets [--dir <path>] [--platforms android,ios] [--check] [--json]`

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { requiredSecrets, WORKFLOW_PATH } from "../lib/generate.js";
import { findGitRoot } from "./snapshot.js";

export interface SecretsArgs {
  dir: string;
  platforms?: string;
  check: boolean;
  json: boolean;
}

function parsePlatforms(raw: string | undefined, workflowText: string | undefined): { android: boolean; ios: boolean } {
  if (raw) {
    const parts = raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    return {
      android: parts.includes("android"),
      ios: parts.includes("ios"),
    };
  }
  if (workflowText) {
    return {
      android: /\bANDROID_KEYSTORE_BASE64\b/.test(workflowText),
      ios: /\bASC_KEY_P8\b/.test(workflowText),
    };
  }
  return { android: true, ios: true };
}

function listGhSecrets(cwd: string): { ok: true; names: Set<string> } | { ok: false; error: string } {
  try {
    const out = execFileSync("gh", ["secret", "list", "--json", "name"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const parsed = JSON.parse(out) as Array<{ name?: string }>;
    const names = new Set(parsed.map((x) => x.name).filter((n): n is string => typeof n === "string"));
    return { ok: true, names };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Could not query GitHub Secrets via 'gh secret list'. Ensure GitHub CLI is installed and authenticated. (${msg})`,
    };
  }
}

export function runSecrets(args: SecretsArgs): number {
  const target = resolve(args.dir);
  const gitRoot = findGitRoot(target) ?? target;
  const wfPath = join(gitRoot, WORKFLOW_PATH);
  const workflowText = existsSync(wfPath) ? readFileSync(wfPath, "utf8") : undefined;

  const platforms = parsePlatforms(args.platforms, workflowText);
  const specs = requiredSecrets(platforms);

  if (!args.check) {
    if (args.json) {
      console.log(JSON.stringify({ ok: true, platforms, secrets: specs }, null, 2));
    } else {
      console.log("Required GitHub Secrets:");
      for (const s of specs) {
        console.log(`  [${s.platform}] ${s.name} — ${s.description}`);
      }
      console.log("\nRun `storeduo secrets --check` to verify which ones are configured via `gh`.");
    }
    return 0;
  }

  const gh = listGhSecrets(gitRoot);
  if (!gh.ok) {
    if (args.json) {
      console.log(JSON.stringify({ ok: false, error: gh.error, secrets: specs }, null, 2));
    } else {
      console.error(`Error: ${gh.error}`);
    }
    return 1;
  }

  const results = specs.map((s) => ({
    ...s,
    configured: gh.names.has(s.name),
  }));
  const missing = results.filter((r) => !r.configured);

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          ok: missing.length === 0,
          platforms,
          configured: results.filter((r) => r.configured).map((r) => r.name),
          missing: missing.map((r) => r.name),
          secrets: results,
        },
        null,
        2,
      ),
    );
    return missing.length === 0 ? 0 : 1;
  }

  for (const r of results) {
    console.log(`${r.configured ? "[OK]     " : "[MISSING]"} ${r.name} (${r.platform}) — ${r.description}`);
  }
  return missing.length === 0 ? 0 : 1;
}
