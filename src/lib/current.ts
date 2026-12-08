// Session helpers for pages: never throw on missing settings, and send
// signed-out visitors to GitHub sign-in.

import { redirect } from "next/navigation";
import { ConfigError } from "./config";
import { GitHubError } from "./github";
import { getSession, type Session } from "./session";

export async function currentSession(): Promise<Session | null> {
  try {
    return await getSession();
  } catch (e) {
    if (e instanceof ConfigError) return null;
    throw e;
  }
}

export async function requireSession(next: string): Promise<Session> {
  const s = await currentSession();
  if (!s) redirect(`/api/auth/login?next=${encodeURIComponent(next)}`);
  return s;
}

/** An expired or revoked GitHub token: sign in again, then come back. */
export function reauthOn401(e: unknown, next: string): void {
  if (e instanceof GitHubError && e.status === 401) redirect(`/api/auth/login?next=${encodeURIComponent(next)}`);
}
