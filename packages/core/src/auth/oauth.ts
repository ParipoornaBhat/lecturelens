import "server-only";
import { Google, generateCodeVerifier, generateState } from "arctic";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@lecturelens/db";
import {
  institutions,
  invitations,
  oauthAccounts,
  roles,
  userProfiles,
  userRoles,
  users,
} from "@lecturelens/db/schema";
import { audit } from "../audit";
import { env } from "../env";
import { acceptInvitation, getInvitationByToken } from "../services/invitations";
import { assertWithinLimits } from "../services/limits";
import { createSession } from "./session";

export { generateCodeVerifier, generateState };
export { safeNext } from "./redirect";

export type GoogleUserInfo = {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
};

export function getGoogleOAuthClient(): Google | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return null;
  }
  const redirectUri = `${env().APP_URL}/api/auth/google/callback`;
  return new Google(clientId, clientSecret, redirectUri);
}

export async function createGoogleAuthorizationURL(state: string, codeVerifier: string): Promise<URL> {
  const client = getGoogleOAuthClient();
  if (!client) {
    throw new Error("Google OAuth credentials (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET) are not configured.");
  }
  return client.createAuthorizationURL(state, codeVerifier, ["openid", "email", "profile"]);
}

export type OAuthCallbackResult =
  | {
      ok: true;
      user: {
        id: string;
        email: string;
        institutionId: string;
      };
      session: {
        token: string;
        expiresAt: Date;
      };
      isNewUser: boolean;
    }
  | {
      ok: false;
      error: "unconfigured" | "invalid_code" | "unverified_email" | "inactive_user" | "no_account" | "error";
      message: string;
    };

export async function handleGoogleCallback(
  code: string,
  codeVerifier: string,
  opts: {
    inviteToken?: string | null;
    ip?: string | null;
    userAgent?: string | null;
  } = {},
): Promise<OAuthCallbackResult> {
  const client = getGoogleOAuthClient();
  if (!client) {
    return {
      ok: false,
      error: "unconfigured",
      message: "Google OAuth is not configured on this server.",
    };
  }

  let tokens;
  try {
    tokens = await client.validateAuthorizationCode(code, codeVerifier);
  } catch (_err) {
    return {
      ok: false,
      error: "invalid_code",
      message: "Invalid or expired authorization code.",
    };
  }

  // Fetch user info from Google's OpenID Connect endpoint
  const accessToken = tokens.accessToken();
  let googleUser: GoogleUserInfo;
  try {
    const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      throw new Error(`Google userinfo failed with status ${res.status}`);
    }
    googleUser = (await res.json()) as GoogleUserInfo;
  } catch (_err) {
    return {
      ok: false,
      error: "error",
      message: "Failed to fetch user profile from Google.",
    };
  }

  if (!googleUser.email || !googleUser.email_verified) {
    return {
      ok: false,
      error: "unverified_email",
      message: "Your Google account email must be verified to sign in.",
    };
  }

  const email = googleUser.email.toLowerCase().trim();

  // 1. Check if OAuth account is already linked
  const [linked] = await db
    .select({
      oauth: oauthAccounts,
      user: users,
    })
    .from(oauthAccounts)
    .innerJoin(users, eq(users.id, oauthAccounts.userId))
    .where(and(eq(oauthAccounts.provider, "google"), eq(oauthAccounts.providerAccountId, googleUser.sub)))
    .limit(1);

  if (linked) {
    if (linked.user.status !== "active") {
      return {
        ok: false,
        error: "inactive_user",
        message: "This account has been deactivated. Please contact your institution administrator.",
      };
    }

    const session = await createSession(linked.user.id, {
      ip: opts.ip,
      userAgent: opts.userAgent,
    });

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, linked.user.id));
    await audit({
      institutionId: linked.user.institutionId,
      actorId: linked.user.id,
      action: "auth.google_login",
      entityType: "user",
      entityId: linked.user.id,
      ip: opts.ip,
    });

    return {
      ok: true,
      user: {
        id: linked.user.id,
        email: linked.user.email,
        institutionId: linked.user.institutionId,
      },
      session,
      isNewUser: false,
    };
  }

  // 2. Check if user already exists by email (link Google OAuth to existing account)
  const [existingUser] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  if (existingUser) {
    if (existingUser.status !== "active") {
      return {
        ok: false,
        error: "inactive_user",
        message: "This account has been deactivated. Please contact your institution administrator.",
      };
    }

    // Link Google OAuth account
    await db
      .insert(oauthAccounts)
      .values({
        userId: existingUser.id,
        provider: "google",
        providerAccountId: googleUser.sub,
      })
      .onConflictDoNothing();

    const session = await createSession(existingUser.id, {
      ip: opts.ip,
      userAgent: opts.userAgent,
    });

    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, existingUser.id));
    await audit({
      institutionId: existingUser.institutionId,
      actorId: existingUser.id,
      action: "auth.google_link",
      entityType: "user",
      entityId: existingUser.id,
      ip: opts.ip,
    });

    return {
      ok: true,
      user: {
        id: existingUser.id,
        email: existingUser.email,
        institutionId: existingUser.institutionId,
      },
      session,
      isNewUser: false,
    };
  }

  // 3. User does not exist yet. Check if an active invitation exists for this email or token!
  const inviteRawToken = opts.inviteToken;

  if (!inviteRawToken) {
    // Look up pending invitation by email
    const [matchingInvite] = await db
      .select({
        id: invitations.id,
        tokenHash: invitations.tokenHash,
      })
      .from(invitations)
      .where(
        and(
          sql`lower(${invitations.email}) = ${email}`,
          isNull(invitations.acceptedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (matchingInvite) {
      // In this case, find invite by matching the pending invitation directly
      // Accept with matching invite record
      const [inviteRow] = await db
        .select({
          invitation: invitations,
          institution: institutions,
          role: roles,
        })
        .from(invitations)
        .innerJoin(institutions, eq(institutions.id, invitations.institutionId))
        .leftJoin(roles, eq(roles.key, invitations.roleKey))
        .where(eq(invitations.id, matchingInvite.id))
        .limit(1);

      if (inviteRow) {
        await assertWithinLimits(inviteRow.invitation.institutionId, "seats", 1);
        const result = await db.transaction(async (tx) => {
          const [newUser] = await tx
            .insert(users)
            .values({
              institutionId: inviteRow.invitation.institutionId,
              email,
              status: "active",
            })
            .returning();

          await tx.insert(userProfiles).values({
            userId: newUser.id,
            displayName: googleUser.name || email.split("@")[0] || "User",
            departmentId: inviteRow.invitation.departmentId,
            classGroupId: inviteRow.invitation.classGroupId,
          });

          if (inviteRow.role) {
            await tx
              .insert(userRoles)
              .values({
                userId: newUser.id,
                roleId: inviteRow.role.id,
              })
              .onConflictDoNothing();
          }

          await tx.insert(oauthAccounts).values({
            userId: newUser.id,
            provider: "google",
            providerAccountId: googleUser.sub,
          });

          await tx
            .update(invitations)
            .set({ acceptedAt: new Date() })
            .where(eq(invitations.id, inviteRow.invitation.id));

          await audit(
            {
              institutionId: inviteRow.invitation.institutionId,
              actorId: newUser.id,
              action: "invitation.accept_google",
              entityType: "invitation",
              entityId: inviteRow.invitation.id,
              ip: opts.ip,
            },
            tx,
          );

          const session = await createSession(newUser.id, {
            ip: opts.ip,
            userAgent: opts.userAgent,
          });

          return {
            newUser,
            session,
          };
        });

        return {
          ok: true,
          user: {
            id: result.newUser.id,
            email: result.newUser.email,
            institutionId: result.newUser.institutionId,
          },
          session: result.session,
          isNewUser: true,
        };
      }
    }
  } else {
    // An explicit invite token was provided via query param
    const invite = await getInvitationByToken(inviteRawToken);
    if (invite) {
      const accepted = await acceptInvitation(
        inviteRawToken,
        {
          displayName: googleUser.name,
          oauth: {
            provider: "google",
            providerAccountId: googleUser.sub,
          },
        },
        {
          ip: opts.ip,
          userAgent: opts.userAgent,
        },
      );

      return {
        ok: true,
        user: {
          id: accepted.userId,
          email,
          institutionId: accepted.institution.id,
        },
        session: accepted.session,
        isNewUser: true,
      };
    }
  }

  // 4. Neither existing user nor pending invitation found
  return {
    ok: false,
    error: "no_account",
    message: "No account or pending invitation was found for this Google email. Please ask your institution administrator for an invitation, or register a new institution.",
  };
}
