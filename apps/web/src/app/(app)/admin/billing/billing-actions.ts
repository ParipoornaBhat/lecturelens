"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  cancelSubscription,
  createSubscriptionCheckout,
  handleRazorpayWebhook,
  resumeSubscription,
  updateBillingDetails,
} from "@lecturelens/core/services/billing";
import { assertNotImpersonating, requirePagePermission } from "@/server/authz";
import type { ActionResult } from "@/server/errors";

const billingDetailsSchema = z.object({
  gstin: z.string().optional(),
  line1: z.string().optional(),
  line2: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  postalCode: z.string().optional(),
  country: z.string().optional(),
});

export async function updateBillingDetailsAction(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("billing.manage");
    assertNotImpersonating(user);

    const parsed = billingDetailsSchema.safeParse({
      gstin: formData.get("gstin")?.toString().trim() || undefined,
      line1: formData.get("line1")?.toString().trim() || undefined,
      line2: formData.get("line2")?.toString().trim() || undefined,
      city: formData.get("city")?.toString().trim() || undefined,
      state: formData.get("state")?.toString().trim() || undefined,
      postalCode: formData.get("postalCode")?.toString().trim() || undefined,
      country: formData.get("country")?.toString().trim() || undefined,
    });

    if (!parsed.success) {
      return { ok: false, error: "Validation failed: please check your inputs." };
    }

    const { gstin, ...address } = parsed.data;

    await updateBillingDetails(user.institutionId, {
      gstin,
      billingAddress: Object.values(address).some(Boolean) ? address : null,
    });

    revalidatePath("/admin/billing");
    return { ok: true, message: "Billing and GST details updated successfully." };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to update billing details." };
  }
}

export async function startCheckoutAction(planKey: string): Promise<ActionResult<{ subscriptionId: string; [key: string]: unknown }>> {
  try {
    const user = await requirePagePermission("billing.manage");
    assertNotImpersonating(user);

    const checkout = await createSubscriptionCheckout(user.institutionId, planKey);
    return { ok: true, data: checkout as { subscriptionId: string; [key: string]: unknown } };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to initiate checkout." };
  }
}

/**
 * Simulates a successful Razorpay checkout payment in development / test mode.
 */
export async function simulatePaymentAction(subscriptionId: string, planKey: string): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("billing.manage");
    assertNotImpersonating(user);

    const paymentId = `pay_sim_${Date.now()}`;
    const amount = planKey === "campus" ? 2359882 : 589882; // incl. 18% GST in paise

    const event = {
      event: "subscription.charged",
      payload: {
        subscription: {
          entity: {
            id: subscriptionId,
            status: "active",
            current_end: Math.floor(Date.now() / 1000) + 30 * 24 * 3600,
            notes: {
              institutionId: user.institutionId,
              planKey,
            },
          },
        },
        payment: {
          entity: {
            id: paymentId,
            amount,
            status: "captured",
            notes: {
              institutionId: user.institutionId,
              planKey,
            },
          },
        },
      },
    };

    const rawBody = JSON.stringify(event);
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET || "rzp_webhook_secret_test";
    const crypto = await import("node:crypto");
    const signature = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");

    await handleRazorpayWebhook(event as Parameters<typeof handleRazorpayWebhook>[0], rawBody, signature);

    revalidatePath("/admin/billing");
    return { ok: true, message: "Subscription activated successfully!" };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Payment simulation failed." };
  }
}

export async function cancelSubscriptionAction(): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("billing.manage");
    assertNotImpersonating(user);

    await cancelSubscription(user.institutionId);
    revalidatePath("/admin/billing");
    return { ok: true, message: "Subscription will cancel at the end of the billing period." };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to cancel subscription." };
  }
}

export async function resumeSubscriptionAction(): Promise<ActionResult> {
  try {
    const user = await requirePagePermission("billing.manage");
    assertNotImpersonating(user);

    await resumeSubscription(user.institutionId);
    revalidatePath("/admin/billing");
    return { ok: true, message: "Subscription renewed successfully." };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || "Failed to resume subscription." };
  }
}
