import { cookies } from "next/headers";
import { type NextRequest, NextResponse, connection } from "next/server";
import { safeNext } from "@lecturelens/core/auth";
import {
  createGoogleAuthorizationURL,
  generateCodeVerifier,
  generateState,
  getGoogleOAuthClient,
} from "@/lib/auth/oauth";
import { env } from "@/lib/env";

export async function GET(request: NextRequest) {
  await connection();
  const client = getGoogleOAuthClient();
  if (!client) {
    const loginUrl = new URL("/login", env().APP_URL);
    loginUrl.searchParams.set("error", "google_unconfigured");
    return NextResponse.redirect(loginUrl);
  }

  const { searchParams } = new URL(request.url);
  const next = searchParams.get("next");
  const inviteToken = searchParams.get("inviteToken");

  const state = generateState();
  const codeVerifier = generateCodeVerifier();
  const authUrl = await createGoogleAuthorizationURL(state, codeVerifier);

  const cookieStore = await cookies();
  const isProd = env().NODE_ENV === "production";
  const cookieOpts = {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 10 * 60, // 10 minutes
  };

  cookieStore.set("ll_oauth_state", state, cookieOpts);
  cookieStore.set("ll_oauth_verifier", codeVerifier, cookieOpts);

  const validatedNext = next ? safeNext(next, env().APP_URL, "") : "";
  if (validatedNext && validatedNext !== "/") {
    cookieStore.set("ll_oauth_next", validatedNext, cookieOpts);
  } else {
    cookieStore.delete("ll_oauth_next");
  }

  if (inviteToken) {
    cookieStore.set("ll_oauth_invite", inviteToken, cookieOpts);
  } else {
    cookieStore.delete("ll_oauth_invite");
  }

  return NextResponse.redirect(authUrl);
}
