import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isAuthToken } from "./lib/auth";

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // /api/widget is open on purpose: four day totals for the iPhone widget, which
  // cannot hold the passcode. See app/api/widget/route.ts before widening it.
  if (path === "/login" || path === "/api/widget") return NextResponse.next();
  if (await isAuthToken(req.cookies.get(AUTH_COOKIE)?.value)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

/* Everything is behind the gate — unlike ClientProgram, no page here is public
   (the one exception is /api/widget, above).
   The matcher excludes Next's own asset routes and the PWA files (manifest,
   icons, service worker, offline page) — the phone fetches those without the cookie. */
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|icons/|sw.js|offline.html).*)"],
};
