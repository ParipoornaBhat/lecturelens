import { cookies } from "next/headers";
import { type NextRequest, NextResponse, connection } from "next/server";
import { handleGoogleCallback } from "@/lib/auth/oauth";
import { loadRolesAndPermissions, setSessionCookie } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { homeFor } from "@/lib/permissions";

export async function GET(request: NextRequest) {
  await connection();
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");

  const cookieStore = await cookies();
  const storedState = cookieStore.get("ll_oauth_state")?.value;
  const codeVerifier = cookieStore.get("ll_oauth_verifier")?.value;
  const next = cookieStore.get("ll_oauth_next")?.value;
  const inviteToken = cookieStore.get("ll_oauth_invite")?.value;

  // Clean up temporary oauth cookies
  cookieStore.delete("ll_oauth_state");
  cookieStore.delete("ll_oauth_verifier");
  cookieStore.delete("ll_oauth_next");
  cookieStore.delete("ll_oauth_invite");

  const loginUrl = new URL("/login", env().APP_URL);

  if (!code || !state || !storedState || state !== storedState || !codeVerifier) {
    loginUrl.searchParams.set("error", "invalid_state");
    loginUrl.searchParams.set("message", "Invalid authentication state or expired request. Please try again.");
    return NextResponse.redirect(loginUrl);
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  const ip = forwardedFor ? forwardedFor.split(",")[0]?.trim() : null;
  const userAgent = request.headers.get("user-agent");

  const result = await handleGoogleCallback(code, codeVerifier, {
    inviteToken,
    ip,
    userAgent,
  });

  if (!result.ok) {
    loginUrl.searchParams.set("error", result.error);
    loginUrl.searchParams.set("message", result.message);
    return NextResponse.redirect(loginUrl);
  }

  await setSessionCookie(result.session.token, result.session.expiresAt);

  if (next && next.startsWith("/") && !next.startsWith("//")) {
    return NextResponse.redirect(new URL(next, env().APP_URL));
  }

  const { roleKeys, permissions } = await loadRolesAndPermissions(result.user.id);
  const destination = homeFor(roleKeys, permissions);
  return NextResponse.redirect(new URL(destination, env().APP_URL));
}
