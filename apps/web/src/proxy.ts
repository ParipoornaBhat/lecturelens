import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic check only: bounce requests without a session cookie to /login before rendering.
 * Real authentication and authorization happen on the server for every page, action and API.
 */
export function proxy(req: NextRequest) {
  if (!req.cookies.has("ll_session")) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/faculty/:path*", "/admin/:path*", "/student/:path*", "/settings/:path*"],
};
