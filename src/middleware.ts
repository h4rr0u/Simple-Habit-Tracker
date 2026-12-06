import { NextResponse, type NextRequest } from "next/server";

/**
 * Desktop request guard and readiness probe.
 *
 * The Tauri shell starts the Next server itself and must not trust whatever is
 * listening on the port: a leftover process could answer first. It therefore
 * sends a random `X-Habit-Desktop-Probe` value (shared through
 * `HABIT_DESKTOP_STARTUP_TOKEN`) to `GET /` and only accepts a response
 * carrying `X-Habit-Desktop-Ready: 1`.
 *
 * The same guard rejects every other Host first, for pages, Server Actions and
 * API routes alike, so a rebinding request cannot reach the desktop app. The
 * probe token is never echoed back; it only switches the ready header on.
 *
 * This file is inert outside the desktop build: without `HABIT_DESKTOP` every
 * request (and every response header) is untouched, so the browser app and the
 * dev server behave exactly as before.
 */
export function middleware(request: NextRequest) {
  if (process.env.HABIT_DESKTOP !== "1") return NextResponse.next();

  // Reject requests that arrived through another hostname (DNS rebinding /
  // stray proxies); the shell only ever dials the loopback address it started.
  const port = process.env.PORT ?? "3000";
  const host = (request.headers.get("host") ?? "").toLowerCase();
  // Rust's `is_allowed_web_url` accepts both loopback spellings.
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) {
    return new NextResponse(null, { status: 421 });
  }

  const expected = process.env.HABIT_DESKTOP_STARTUP_TOKEN ?? "";
  const probe = request.headers.get("x-habit-desktop-probe");
  if (expected === "" || probe === null || probe !== expected) {
    return NextResponse.next();
  }

  // The token is correct, so this really is the shell; only `GET /` counts as
  // ready, and the marker rides on the normal page response.
  if (request.method !== "GET" || request.nextUrl.pathname !== "/") {
    return NextResponse.next();
  }

  const response = NextResponse.next();
  response.headers.set("X-Habit-Desktop-Ready", "1");
  return response;
}

export const config = {
  // Covers pages, Server Actions and API routes; static assets are cheap to
  // pass through the Host check and must not stay reachable otherwise.
  matcher: "/:path*",
};