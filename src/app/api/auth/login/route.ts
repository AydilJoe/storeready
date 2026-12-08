import { NextResponse, type NextRequest } from "next/server";
import { serverConfig } from "@/lib/config";
import { STATE_COOKIE, cookieOptions, safeNext, sealState } from "@/lib/session";

// Sends the user to GitHub to sign in with the storeready GitHub App.
export async function GET(request: NextRequest) {
  const cfg = serverConfig();
  const origin = cfg.appUrl ?? request.nextUrl.origin;
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  const next = safeNext(request.nextUrl.searchParams.get("next"));

  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", `${origin}/api/auth/callback`);
  url.searchParams.set("state", state);

  const res = NextResponse.redirect(url);
  const sealed = await sealState({ state, next, exp: Math.floor(Date.now() / 1000) + 600 }, cfg.sessionSecret);
  res.cookies.set(STATE_COOKIE, sealed, cookieOptions(600));
  return res;
}
