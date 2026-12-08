import { NextResponse, type NextRequest } from "next/server";
import { serverConfig } from "@/lib/config";
import { sameOrigin } from "@/lib/input";
import { SESSION_COOKIE } from "@/lib/session";

export async function POST(request: NextRequest) {
  const cfg = serverConfig();
  if (!sameOrigin(request, cfg.appUrl)) return new NextResponse("Forbidden", { status: 403 });
  const res = NextResponse.redirect(new URL("/", cfg.appUrl ?? request.nextUrl.origin), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
