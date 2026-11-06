import { sql } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { loadRolesAndPermissions, type AuthUser } from "@/lib/auth/session";
import { seed } from "@/db/seed";

export type Seeded = Awaited<ReturnType<typeof seed>>;

export async function reseed() {
  return seed({ quiet: true });
}

/** Build the same AuthUser the session layer would, without cookies. */
export async function asUser(email: string): Promise<AuthUser> {
  const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`);
  if (!u) throw new Error(`No user ${email}`);
  const { roleKeys, roleNames, permissions } = await loadRolesAndPermissions(u.id);
  return { id: u.id, institutionId: u.institutionId, email: u.email, displayName: email, title: null, avatarAssetId: null, roles: roleKeys, roleNames, permissions, impersonator: null };
}

export const EMAILS = {
  admin: "admin@lecturelens.dev",
  priya: "priya.sharma@lecturelens.dev",
  rahul: "rahul.verma@lecturelens.dev",
  anjali: "anjali.krishnan@lecturelens.dev",
  neha: "neha.bose@lecturelens.dev",
  aarav: "aarav.patel@lecturelens.dev",
};

/** Minimal bytes that pass WebM magic-number sniffing (mock STT never decodes them). */
export const fakeWebm = () => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048, 7)]);

export const clientId = () => crypto.randomUUID();
