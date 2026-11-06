"use server";

import { randomBytes } from "node:crypto";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import { loginAttempts, passwordResetTokens, userProfiles, users } from "@/db/schema";
import { hashPassword, passwordPolicy, verifyPassword } from "@/lib/auth/password";
import {
  clearSessionCookie,
  createSession,
  getCurrentUser,
  hashToken,
  invalidateAllSessionsForUser,
  invalidateSession,
  loadRolesAndPermissions,
  requestMeta,
  SESSION_COOKIE,
  setSessionCookie,
} from "@/lib/auth/session";
import { env } from "@/lib/env";
import { createLogger } from "@/lib/logging";
import { homeFor } from "@/lib/permissions";
import { cookies } from "next/headers";
import { audit } from "../audit";
import type { ActionResult } from "../errors";

const log = createLogger("auth");
const WINDOW_MS = 15 * 60_000;
const MAX_FAILS_PER_EMAIL = 5;
const MAX_FAILS_PER_IP = 25;

const loginSchema = z.object({
  email: z.email("Enter a valid email address").transform((e) => e.toLowerCase().trim()),
  password: z.string().min(1, "Enter your password"),
  next: z.string().optional(),
});

/** Only allow same-site relative redirects after login. */
function safeNext(next: string | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

export async function loginAction(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { email, password } = parsed.data;
  const meta = await requestMeta();
  const since = new Date(Date.now() - WINDOW_MS);

  const [[byEmail], [byIp]] = await Promise.all([
    db.select({ n: count() }).from(loginAttempts).where(and(eq(loginAttempts.email, email), eq(loginAttempts.success, false), gt(loginAttempts.createdAt, since))),
    meta.ip
      ? db.select({ n: count() }).from(loginAttempts).where(and(eq(loginAttempts.ip, meta.ip), eq(loginAttempts.success, false), gt(loginAttempts.createdAt, since)))
      : Promise.resolve([{ n: 0 }]),
  ]);
  if (byEmail.n >= MAX_FAILS_PER_EMAIL || byIp.n >= MAX_FAILS_PER_IP) {
    return { ok: false, error: "Too many sign-in attempts. Please wait 15 minutes and try again." };
  }

  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  const valid = await verifyPassword(password, user?.passwordHash);
  await db.insert(loginAttempts).values({ email, ip: meta.ip, success: valid && user?.status === "active" });

  if (!user || !valid) return { ok: false, error: "That email and password combination is incorrect." };
  if (user.status !== "active") return { ok: false, error: "This account is not active. Contact your administrator." };

  const { token, expiresAt } = await createSession(user.id, meta);
  await setSessionCookie(token, expiresAt);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "auth.login", entityType: "user", entityId: user.id, ip: meta.ip });

  const { roleKeys, permissions } = await loadRolesAndPermissions(user.id);
  redirect(safeNext(parsed.data.next) ?? homeFor(roleKeys, permissions));
}

export async function logoutAction() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await getCurrentUser();
  // Signing out while viewing as someone ends the impersonation instead.
  if (user?.impersonator) {
    const { stopImpersonationAction } = await import("./impersonation");
    return stopImpersonationAction();
  }
  if (token) await invalidateSession(token);
  await clearSessionCookie();
  if (user) await audit({ institutionId: user.institutionId, actorId: user.id, action: "auth.logout", entityType: "user", entityId: user.id });
  redirect("/login");
}

/* ------------------------------ Password reset ------------------------------ */

export async function requestPasswordResetAction(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const parsed = z.object({ email: z.email("Enter a valid email address") }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Enter a valid email address." };
  const email = parsed.data.email.toLowerCase().trim();
  const generic: ActionResult = { ok: true, message: "If an account exists for that email, a reset link is on its way." };

  const [user] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  if (!user || user.status !== "active") return generic;

  const [recent] = await db
    .select({ n: count() })
    .from(passwordResetTokens)
    .where(and(eq(passwordResetTokens.userId, user.id), gt(passwordResetTokens.createdAt, new Date(Date.now() - WINDOW_MS))));
  if (recent.n >= 3) return generic;

  const token = randomBytes(32).toString("base64url");
  await db.insert(passwordResetTokens).values({ id: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + 60 * 60_000) });
  const link = `${env().APP_URL}/reset-password/${token}`;

  // Mail delivery is a provider integration; in development the link is logged (clearly labelled).
  if (env().NODE_ENV !== "production") log.info("[DEV MAIL] password reset link", { to: email, link });
  else log.warn("password reset requested but no mail provider is configured", { userId: user.id });

  await audit({ institutionId: user.institutionId, actorId: user.id, action: "auth.reset_requested", entityType: "user", entityId: user.id });
  return generic;
}

const resetSchema = z
  .object({
    token: z.string().min(20),
    password: z.string().refine(passwordPolicy.check, passwordPolicy.describe),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" });

export async function resetPasswordAction(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const parsed = resetSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const id = hashToken(parsed.data.token);
  const done = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.id, id), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, new Date())))
      .for("update");
    if (!row) return null;
    await tx.update(passwordResetTokens).set({ usedAt: new Date() }).where(eq(passwordResetTokens.id, id));
    await tx
      .update(users)
      .set({ passwordHash: await hashPassword(parsed.data.password), passwordChangedAt: new Date() })
      .where(eq(users.id, row.userId));
    return row.userId;
  });
  if (!done) return { ok: false, error: "This reset link is invalid or has expired. Request a new one." };
  await invalidateAllSessionsForUser(done);
  await audit({ actorId: done, action: "auth.password_reset", entityType: "user", entityId: done });
  return { ok: true, message: "Password updated. You can now sign in." };
}

/* --------------------------------- Profile --------------------------------- */

export async function updateProfileAction(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.impersonator) return { ok: false, error: "Changes are disabled while viewing as another user." };
  const parsed = z
    .object({ displayName: z.string().trim().min(2, "Enter your name").max(120), title: z.string().trim().max(120).optional() })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors };
  await db
    .insert(userProfiles)
    .values({ userId: user.id, displayName: parsed.data.displayName, title: parsed.data.title || null })
    .onConflictDoUpdate({ target: userProfiles.userId, set: { displayName: parsed.data.displayName, title: parsed.data.title || null } });
  return { ok: true, message: "Profile saved." };
}

export async function changePasswordAction(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.impersonator) return { ok: false, error: "Changes are disabled while viewing as another user." };
  const parsed = z
    .object({
      current: z.string().min(1, "Enter your current password"),
      password: z.string().refine(passwordPolicy.check, passwordPolicy.describe),
      confirm: z.string(),
    })
    .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const [row] = await db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, user.id));
  if (!(await verifyPassword(parsed.data.current, row?.hash))) {
    return { ok: false, error: "Current password is incorrect.", fieldErrors: { current: ["Incorrect password"] } };
  }
  await db.update(users).set({ passwordHash: await hashPassword(parsed.data.password), passwordChangedAt: new Date() }).where(eq(users.id, user.id));
  await invalidateAllSessionsForUser(user.id);
  const { token, expiresAt } = await createSession(user.id, await requestMeta());
  await setSessionCookie(token, expiresAt);
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "auth.password_changed", entityType: "user", entityId: user.id });
  return { ok: true, message: "Password changed. Other devices have been signed out." };
}
