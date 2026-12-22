import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";

// The AI connector (/mcp, /oauth/, /.well-known/) checks its own sign-in.
const PUBLIC_PREFIXES = ["/login", "/t/", "/setup", "/api/", "/mcp", "/oauth/", "/.well-known/"];

/**
 * A quick gate with no network calls: send people without a session cookie to sign in.
 * The real check happens where the data is read (/api/data and every save check the
 * session, and row level security limits every query), so this stays instant.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
  if (isPublic) return NextResponse.next();

  if (!isSupabaseConfigured()) return NextResponse.redirect(new URL("/setup", request.url));

  const hasSession = request.cookies.getAll().some((c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"));
  if (!hasSession) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|sw.js|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
