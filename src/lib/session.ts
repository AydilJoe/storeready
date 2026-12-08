// The signed-in user's GitHub token, kept only in an encrypted, httpOnly
// cookie. There is no database: signing out deletes the cookie, and the token
// expires on GitHub's side after 8 hours anyway.

import { cookies } from "next/headers";
import { serverConfig } from "./config";
import { seal, unseal } from "./seal";

export const SESSION_COOKIE = "sd_session";
export const STATE_COOKIE = "sd_oauth";

export interface Session {
  token: string;
  login: string;
  /** Seconds since the epoch. */
  exp: number;
}

export interface OAuthState {
  state: string;
  next: string;
  exp: number;
}

const now = () => Math.floor(Date.now() / 1000);

export function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export async function sealSession(s: Session, secret: string): Promise<string> {
  return seal(s, secret, "session");
}

export async function readSession(value: string | undefined, secret: string): Promise<Session | null> {
  const s = await unseal<Session>(value, secret, "session");
  if (!s || typeof s.token !== "string" || typeof s.login !== "string" || typeof s.exp !== "number") return null;
  return s.exp > now() ? s : null;
}

/** The current user's session, or null. For server components and route handlers. */
export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  return readSession(store.get(SESSION_COOKIE)?.value, serverConfig().sessionSecret);
}

export async function sealState(s: OAuthState, secret: string): Promise<string> {
  return seal(s, secret, "oauth-state");
}

export async function readState(value: string | undefined, secret: string): Promise<OAuthState | null> {
  const s = await unseal<OAuthState>(value, secret, "oauth-state");
  if (!s || typeof s.state !== "string" || typeof s.next !== "string" || typeof s.exp !== "number") return null;
  return s.exp > now() ? s : null;
}

/** Only same-site paths, so the login flow can't be used to send people elsewhere. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/repos";
  return next;
}
