"use server";

import { z } from "zod";
import { db } from "@/db";
import { systemSettings } from "@/db/schema";
import { audit } from "../audit";
import { assertNotImpersonating, assertPermission, requireApiUser } from "../authz";
import { AppError, type ActionResult } from "../errors";
import { emailUsageReport } from "../services/analytics";

/** Email the usage report to the Principal (and remember the address). */
export async function emailUsageReportAction(_p: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  try {
    const user = await requireApiUser();
    assertNotImpersonating(user);
    assertPermission(user, "reports.view");
    const parsed = z
      .object({ to: z.email("Enter a valid email"), from: z.iso.date(), until: z.iso.date() })
      .safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
    const { to, from, until } = parsed.data;
    await emailUsageReport(user, to, { from: new Date(from), to: new Date(`${until}T23:59:59`) });
    await db
      .insert(systemSettings)
      .values({ institutionId: user.institutionId, key: "reports.principal_email", value: to, updatedById: user.id })
      .onConflictDoUpdate({ target: [systemSettings.institutionId, systemSettings.key], set: { value: to, updatedById: user.id } });
    await audit({ institutionId: user.institutionId, actorId: user.id, action: "report.usage_emailed", entityType: "report", metadata: { to, from, until } });
    return { ok: true, message: `Usage report sent to ${to}.` };
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    throw err;
  }
}
