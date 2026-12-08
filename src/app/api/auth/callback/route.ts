import { NextResponse, type NextRequest } from "next/server";
import { serverConfig } from "@/lib/config";
import { GitHub, getLogin } from "@/lib/github";
import { SESSION_COOKIE, STATE_COOKIE, cookieOptions, readState, sealSession } from "@/lib/session";

const EIGHT_HOURS = 8 * 60 * 60;

// GitHub sends the user back here with a one-time code. Swap it for a user
// token, keep the token in an encrypted cookie, and carry on to `next`.
export async function GET(request: NextRequest) {
  const cfg = serverConfig();
  const origin = cfg.appUrl ?? request.nextUrl.origin;
  const fail = (reason: string) => {
    const res = NextResponse.redirect(new URL(`/?signin=${reason}`, origin));
    res.cookies.delete(STATE_COOKIE);
    return res;
  };

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const saved = await readState(request.cookies.get(STATE_COOKIE)?.value, cfg.sessionSecret);
  if (!code || !state || !saved || saved.state !== state) return fail("expired");

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "storeready" },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code,
      redirect_uri: `${origin}/api/auth/callback`,
    }),
    cache: "no-store",
  });
  const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!tokenRes.ok || !token.access_token) return fail("refused");

  let login: string;
  try {
    login = await getLogin(new GitHub(token.access_token));
  } catch {
    return fail("refused");
  }

  const lifetime = Math.min(token.expires_in ?? EIGHT_HOURS, EIGHT_HOURS);
  const exp = Math.floor(Date.now() / 1000) + lifetime;
  const res = NextResponse.redirect(new URL(saved.next, origin));
  res.cookies.set(SESSION_COOKIE, await sealSession({ token: token.access_token, login, exp }, cfg.sessionSecret), cookieOptions(lifetime));
  res.cookies.delete(STATE_COOKIE);
  return res;
}
