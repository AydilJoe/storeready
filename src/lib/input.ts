// Checks for anything that arrives from a browser.

import { type SetupOptions, validateOptions } from "./generate";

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
  const options = {
    android: bool(r.android),
    ios: bool(r.ios),
    buildCommand: str(r.buildCommand),
    packageManager: str(r.packageManager),
    nodeVersion: str(r.nodeVersion),
    androidCommitted: bool(r.androidCommitted),
    iosCommitted: bool(r.iosCommitted),
    playLanguage: str(r.playLanguage),
  } as SetupOptions;
  const errors = validateOptions(options);
  return errors.length ? { errors } : { options, errors };
}

/**
 * A state-changing request must come from this site. SameSite=Lax cookies
 * already stop most cross-site posts; this closes the rest.
 */
export function sameOrigin(request: Request, appUrl?: string): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const expected = appUrl ?? new URL(request.url).origin;
  return origin === expected;
}
