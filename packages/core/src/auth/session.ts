import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, sql, type SQL } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { cache } from "react";
import { db } from "@lecturelens/db";
import { rolePermissions, roles, sessions, userProfiles, userRoles, users } from "@lecturelens/db/schema";
import { env } from "../env";
import { isPermission, type Permission } from "../permissions";

export const SESSION_COOKIE = "ll_session";
const RENEW_THRESHOLD_MS = 24 * 60 * 60 * 1000;

export type AuthUser = {
  id: string;
  institutionId: string;
  email: string;
  displayName: string;
  title: string | null;
  avatarAssetId: string | null;
  /** Role keys: system roles (admin | faculty | ta | student) or custom role slugs. */
  roles: string[];
  roleNames: string[];
  permissions: Permission[];
  /** Present while an administrator is viewing the portal as this user. Such sessions have the user's own permissions. */
  impersonator: { id: string; name: string } | null;
};

export const IMPERSONATION_RETURN_COOKIE = "ll_return";
export const IMPERSONATION_TTL_MS = 60 * 60 * 1000;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function ttlMs() {
  return env().SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;
}

export async function createSession(
  userId: string,
  meta: { ip?: string | null; userAgent?: string | null },
  opts: { impersonatorId?: string; ttlMs?: number } = {},
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + (opts.ttlMs ?? ttlMs()));
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    expiresAt,
    ip: meta.ip ?? null,
    userAgent: meta.userAgent?.slice(0, 400) ?? null,
    impersonatorId: opts.impersonatorId ?? null,
  });
  return { token, expiresAt };
}

export async function setSessionCookie(token: string, expiresAt: Date, name = SESSION_COOKIE) {
  (await cookies()).set(name, token, {
    httpOnly: true,
    secure: env().NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function invalidateSession(token: string) {
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

export async function invalidateAllSessionsForUser(userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/** Load the user behind a raw session token, sliding the expiry when it is close. */
export async function validateSessionToken(token: string): Promise<AuthUser | null> {
  const sessionId = hashToken(token);
  // Session/user and roles/permissions load concurrently: one database round trip per request.
  const [[row], access] = await Promise.all([
    db
      .select({
        session: sessions,
        user: users,
        profile: userProfiles,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(and(eq(sessions.id, sessionId), gt(sessions.expiresAt, new Date())))
      .limit(1),
    rolesAndPermissions(sql`(select ${sessions.userId} from ${sessions} where ${sessions.id} = ${sessionId})`),
  ]);

  if (!row || row.user.status !== "active") return null;

  // Sessions issued before a password change are revoked.
  if (row.user.passwordChangedAt && row.session.createdAt < row.user.passwordChangedAt) {
    await db.delete(sessions).where(eq(sessions.id, sessionId));
    return null;
  }

  // Impersonation sessions have a fixed short lifetime – never extended.
  if (!row.session.impersonatorId && row.session.expiresAt.getTime() - Date.now() < ttlMs() - RENEW_THRESHOLD_MS) {
    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() + ttlMs()), lastSeenAt: new Date() })
      .where(eq(sessions.id, sessionId));
  }

  const { roleKeys, roleNames, permissions } = access;
  let impersonator: AuthUser["impersonator"] = null;
  if (row.session.impersonatorId) {
    const [imp] = await db
      .select({ id: users.id, name: userProfiles.displayName, email: users.email, status: users.status })
      .from(users)
      .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
      .where(eq(users.id, row.session.impersonatorId));
    if (!imp || imp.status !== "active") return null;
    impersonator = { id: imp.id, name: imp.name ?? imp.email };
  }
  return {
    id: row.user.id,
    institutionId: row.user.institutionId,
    email: row.user.email,
    displayName: row.profile?.displayName ?? row.user.email,
    title: row.profile?.title ?? null,
    avatarAssetId: row.profile?.avatarAssetId ?? null,
    roles: roleKeys,
    roleNames,
    permissions,
    impersonator,
  };
}

export async function loadRolesAndPermissions(userId: string) {
  return rolesAndPermissions(sql`${userId}::uuid`);
}

/** A user's roles with their permissions, in a single query. */
async function rolesAndPermissions(userId: SQL) {
  const rows = await db
    .select({
      key: roles.key,
      name: roles.name,
      permissions: sql<string[]>`coalesce(array_agg(${rolePermissions.permission}) filter (where ${rolePermissions.permission} is not null), '{}')`,
    })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .where(eq(userRoles.userId, userId))
    .groupBy(roles.id, roles.key, roles.name);
  return {
    roleKeys: rows.map((r) => r.key),
    roleNames: rows.map((r) => r.name),
    permissions: [...new Set(rows.flatMap((r) => r.permissions))].filter(isPermission),
  };
}

/** Current user for this request (deduplicated per render). Returns null when signed out. */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  await connection(); // session validation is time-dependent: always request-time
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return validateSessionToken(token);
});

export async function requestMeta() {
  const h = await headers();
  return {
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? null,
    userAgent: h.get("user-agent"),
  };
}
