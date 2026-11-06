"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  extendPlatformTenantTrial,
  startPlatformTenantImpersonation,
  updatePlatformTenantPlan,
  updatePlatformTenantStatus,
} from "@lecturelens/core/services/platform";
import { assertNotImpersonating, requirePagePermission } from "@/server/authz";
import type { ActionResult } from "@/server/errors";

export async function extendTrialAction(institutionId: string, days: number): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("platform.admin");
    assertNotImpersonating(user);

    await extendPlatformTenantTrial(institutionId, days);
    revalidatePath("/platform");
    revalidatePath(`/platform/tenants/${institutionId}`);
    return { ok: true, message: `Trial extended by ${days} days.` };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to extend trial." };
  }
}

export async function updatePlanAction(
  institutionId: string,
  planKey: "free" | "pro" | "campus",
): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("platform.admin");
    assertNotImpersonating(user);

    await updatePlatformTenantPlan(institutionId, planKey);
    revalidatePath("/platform");
    revalidatePath(`/platform/tenants/${institutionId}`);
    return { ok: true, message: `Plan updated to ${planKey}.` };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to update plan." };
  }
}

export async function updateStatusAction(
  institutionId: string,
  status: "trial" | "active" | "past_due" | "cancelled" | "suspended",
): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("platform.admin");
    assertNotImpersonating(user);

    await updatePlatformTenantStatus(institutionId, status);
    revalidatePath("/platform");
    revalidatePath(`/platform/tenants/${institutionId}`);
    return { ok: true, message: `Tenant status set to ${status}.` };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to update status." };
  }
}

export async function impersonateAdminAction(targetUserId: string): Promise<ActionResult> {
  let redirectUrl: string;
  try {
    const user = await requirePagePermission("platform.admin");
    assertNotImpersonating(user);

    const result = await startPlatformTenantImpersonation(targetUserId);
    redirectUrl = result.redirectUrl;
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to start impersonation." };
  }

  redirect(redirectUrl);
}
