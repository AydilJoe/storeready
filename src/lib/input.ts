// Option parsing and safe default derivation (pure, no I/O).

import { validateCapacitorChoices, type CapacitorChoices } from "./capacitorize.js";
import { validateOptions, type SetupOptions } from "./generate.js";

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function validRepoName(owner: unknown, repo: unknown): owner is string {
  return (
    typeof owner === "string" &&
    typeof repo === "string" &&
    OWNER_RE.test(owner) &&
    REPO_RE.test(repo) &&
    repo !== "." &&
    repo !== ".."
  );
}

/** Rebuilds SetupOptions field by field, so unknown keys never pass through. */
export function parseOptions(raw: unknown): { options?: SetupOptions; errors: string[] } {
  if (!raw || typeof raw !== "object") return { errors: ["Missing options."] };
  const r = raw as Record<string, unknown>;
  const bool = (v: unknown) => v === true;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const options: SetupOptions = {
    android: bool(r.android),
    ios: bool(r.ios),
    buildCommand: str(r.buildCommand),
    packageManager: str(r.packageManager) as SetupOptions["packageManager"],
    nodeVersion: str(r.nodeVersion) as SetupOptions["nodeVersion"],
    androidCommitted: bool(r.androidCommitted),
    iosCommitted: bool(r.iosCommitted),
    playLanguage: str(r.playLanguage),
    trigger: (typeof r.trigger === "string" ? r.trigger : "tag") as SetupOptions["trigger"],
    releaseBranch: typeof r.releaseBranch === "string" && r.releaseBranch ? r.releaseBranch : "main",
    ...(typeof r.subdir === "string" && r.subdir ? { subdir: r.subdir } : {}),
    ...(r.assets && typeof r.assets === "object"
      ? {
          assets: {
            assetPath: str((r.assets as Record<string, unknown>).assetPath) as "assets" | "resources",
            iconBackground: str((r.assets as Record<string, unknown>).iconBackground),
            splashBackground: str((r.assets as Record<string, unknown>).splashBackground),
            splashBackgroundDark: str((r.assets as Record<string, unknown>).splashBackgroundDark),
          },
        }
      : {}),
  };
  const errors = validateOptions(options);
  return errors.length ? { errors } : { options, errors };
}

export function parseCapacitorChoices(raw: unknown): { choices?: CapacitorChoices; errors: string[] } {
  if (!raw || typeof raw !== "object") return { errors: ["Missing Capacitor choices."] };
  const r = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const optStr = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const choices: CapacitorChoices = {
    appId: str(r.appId).trim(),
    appName: str(r.appName).trim(),
    webDir: str(r.webDir).trim(),
    ...(optStr(r.iconBackground) ? { iconBackground: optStr(r.iconBackground) } : {}),
    ...(optStr(r.splashBackground) ? { splashBackground: optStr(r.splashBackground) } : {}),
    ...(optStr(r.splashBackgroundDark) ? { splashBackgroundDark: optStr(r.splashBackgroundDark) } : {}),
  };
  const errors = validateCapacitorChoices(choices);
  return errors.length ? { errors } : { choices, errors };
}

export function defaultAppName(rawName: string): string {
  const words = rawName
    .replace(/^@[^/]+\//, "")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  const joined = words.join(" ") || "My App";
  return joined.slice(0, 30).trim();
}

export function defaultAppId(owner: string, repo: string): string {
  const seg = (s: string, fallback: string) => {
    const clean = s.toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (!clean) return fallback;
    return /^[0-9]/.test(clean) ? `app${clean}` : clean;
  };
  return `com.${seg(owner, "myorg")}.${seg(repo, "myapp")}`;
}
