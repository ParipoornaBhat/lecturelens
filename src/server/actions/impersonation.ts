"use server";

import { and, eq, gt, isNull } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { sessions, userProfiles, users } from "@/db/schema";
import {
  createSession,
  getCurrentUser,
  hashToken,
  IMPERSONATION_RETURN_COOKIE,
  IMPERSONATION_TTL_MS,
  invalidateSession,
  loadRolesAndPermissions,
  requestMeta,
  SESSION_COOKIE,
  setSessionCookie,
} from "@/lib/auth/session";
import { homeFor } from "@/lib/permissions";
import { audit } from "../audit";
import { can } from "../authz";
import type { ActionResult } from "../errors";

/**
 * Start a read-only "View as" session for another user (support/troubleshooting).
 * Safeguards: requires users.impersonate; same institution; target must be active and must not
 * hold admin-level permissions; no nesting; 60-minute fixed lifetime; audited start and stop.
 */
export async function startImpersonationAction(targetUserId: string): Promise<ActionResult> {
  const admin = await getCurrentUser();
  if (!admin) redirect("/login");
  if (admin.impersonator) return { ok: false, error: "You're already viewing as someone. Return to your account first." };
  if (!can(admin, "users.impersonate")) return { ok: false, error: "You don't have permission to view as other users." };
  if (!z.uuid().safeParse(targetUserId).success) return { ok: false, error: "User not found." };
  if (targetUserId === admin.id) return { ok: false, error: "That's you." };

  const [target] = await db
    .select({ id: users.id, institutionId: users.institutionId, status: users.status, email: users.email, name: userProfiles.displayName })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, targetUserId));
  if (!target || target.institutionId !== admin.institutionId) return { ok: false, error: "User not found." };
  if (target.status !== "active") return { ok: false, error: "Only active accounts can be viewed." };

  const { roleKeys, permissions } = await loadRolesAndPermissions(target.id);
  if (permissions.some((p) => p === "admin.access" || p === "users.impersonate" || p === "roles.manage" || p === "users.manage")) {
    return { ok: false, error: "Accounts with administrator permissions can't be viewed as." };
  }

  const jar = await cookies();
  const adminToken = jar.get(SESSION_COOKIE)?.value;
  if (!adminToken) redirect("/login");

  const meta = await requestMeta();
  const { token, expiresAt } = await createSession(target.id, meta, { impersonatorId: admin.id, ttlMs: IMPERSONATION_TTL_MS });
  await setSessionCookie(adminToken, expiresAt, IMPERSONATION_RETURN_COOKIE);
  await setSessionCookie(token, expiresAt);
  await audit({
    institutionId: admin.institutionId,
    actorId: admin.id,
    action: "user.impersonate.start",
    entityType: "user",
    entityId: target.id,
    metadata: { target: target.email },
    ip: meta.ip,
  });
  redirect(homeFor(roleKeys, permissions));
}

/** End "View as" and return to the administrator's own session. */
export async function stopImpersonationAction(): Promise<ActionResult> {
  const jar = await cookies();
  const current = await getCurrentUser();
  const impToken = jar.get(SESSION_COOKIE)?.value;
  const returnToken = jar.get(IMPERSONATION_RETURN_COOKIE)?.value;

  if (impToken && current?.impersonator) {
    await invalidateSession(impToken);
    await audit({
      institutionId: current.institutionId,
      actorId: current.impersonator.id,
      action: "user.impersonate.stop",
      entityType: "user",
      entityId: current.id,
    });
  }
  jar.delete(IMPERSONATION_RETURN_COOKIE);

  // Restore the admin session only if it is still valid and is a normal session.
  if (returnToken) {
    const [s] = await db
      .select({ expiresAt: sessions.expiresAt })
      .from(sessions)
      .where(and(eq(sessions.id, hashToken(returnToken)), gt(sessions.expiresAt, new Date()), isNull(sessions.impersonatorId)));
    if (s) {
      await setSessionCookie(returnToken, s.expiresAt);
      redirect("/admin/users");
    }
  }
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
