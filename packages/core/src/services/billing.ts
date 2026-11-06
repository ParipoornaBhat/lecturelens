import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { jsPDF } from "jspdf";
import Razorpay from "razorpay";
import { db } from "@lecturelens/db";
import { institutions, invoices, plans, subscriptions } from "@lecturelens/db/schema";
import { AppError, notFound } from "../errors";
import { storeFile } from "./files";

export const GST_RATE = 0.18; // 18% standard GST on SaaS in India

/**
 * Initialize Razorpay client. Uses test keys or safe fallbacks in development.
 */
export function getRazorpayClient() {
  const key_id = process.env.RAZORPAY_KEY_ID || "rzp_test_placeholder";
  const key_secret = process.env.RAZORPAY_KEY_SECRET || "rzp_secret_placeholder";
  return new Razorpay({ key_id, key_secret });
}

export function isRazorpayLive(): boolean {
  const key = process.env.RAZORPAY_KEY_ID;
  return Boolean(key && !key.startsWith("rzp_test_placeholder"));
}

/**
 * Calculates 18% GST from a base price in paise.
 */
export function calculateGst(basePaise: number): number {
  return Math.round(basePaise * GST_RATE);
}

/**
 * Extracts 18% GST component from an inclusive total in paise.
 */
export function extractGstFromTotal(totalPaise: number): number {
  return Math.round(totalPaise * (GST_RATE / (1 + GST_RATE)));
}

/**
 * Returns all public pricing plans.
 */
export async function listPlans() {
  return db
    .select()
    .from(plans)
    .where(eq(plans.isPublic, true))
    .orderBy(plans.priceInrPaise);
}

/**
 * Returns a specific plan by key.
 */
export async function getPlan(key: string) {
  const [plan] = await db.select().from(plans).where(eq(plans.key, key)).limit(1);
  return plan ?? null;
}

/**
 * Updates an institution's GSTIN and billing address.
 */
export async function updateBillingDetails(
  institutionId: string,
  input: {
    gstin?: string | null;
    billingAddress?: {
      line1?: string;
      line2?: string;
      city?: string;
      state?: string;
      postalCode?: string;
      country?: string;
    } | null;
  },
) {
  if (input.gstin) {
    const trimmed = input.gstin.trim().toUpperCase();
    // Validate Indian GSTIN format: 2 numbers, 5 letters, 4 numbers, 1 letter, 1 alphanumeric, 'Z', 1 alphanumeric
    const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
    if (!gstinRegex.test(trimmed)) {
      throw new AppError("VALIDATION", "Invalid GSTIN format. Example: 29AABCU9603R1ZM");
    }
    input.gstin = trimmed;
  }

  const [updated] = await db
    .update(institutions)
    .set({
      gstin: input.gstin ?? null,
      billingAddress: input.billingAddress ?? null,
      updatedAt: new Date(),
    })
    .where(eq(institutions.id, institutionId))
    .returning();

  return updated;
}

/**
 * Prepares a subscription checkout session for Razorpay.
 */
export async function createSubscriptionCheckout(
  institutionId: string,
  planKey: string,
) {
  const [inst] = await db.select().from(institutions).where(eq(institutions.id, institutionId)).limit(1);
  if (!inst) throw notFound("Institution");

  const plan = await getPlan(planKey);
  if (!plan) throw notFound("Plan");

  const basePricePaise = plan.priceInrPaise;
  const gstPaise = calculateGst(basePricePaise);
  const totalAmountPaise = basePricePaise + gstPaise;

  const keyId = process.env.RAZORPAY_KEY_ID || "rzp_test_placeholder";
  let razorpaySubscriptionId: string;

  if (isRazorpayLive() && plan.razorpayPlanId) {
    try {
      const rzp = getRazorpayClient();
      const sub = await rzp.subscriptions.create({
        plan_id: plan.razorpayPlanId,
        total_count: 12,
        quantity: 1,
        customer_notify: 1,
        notes: {
          institutionId,
          planKey,
        },
      });
      razorpaySubscriptionId = (sub as { id: string }).id;
    } catch {
      // Fallback in test mode or if plan_id is not yet registered in live account
      razorpaySubscriptionId = `sub_test_${randomUUID().slice(0, 12)}`;
    }
  } else {
    // Development / Test mode mock subscription ID
    razorpaySubscriptionId = `sub_test_${randomUUID().slice(0, 12)}`;
  }

  // Record pending or updated subscription
  const [existingSub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.institutionId, institutionId))
    .limit(1);

  if (existingSub) {
    await db
      .update(subscriptions)
      .set({
        planKey,
        razorpaySubscriptionId,
        status: "trialing",
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.id, existingSub.id));
  } else {
    await db.insert(subscriptions).values({
      institutionId,
      planKey,
      razorpaySubscriptionId,
      status: "trialing",
    });
  }

  return {
    subscriptionId: razorpaySubscriptionId,
    keyId,
    planKey: plan.key,
    planName: plan.name,
    basePricePaise,
    gstPaise,
    totalAmountPaise,
    currency: "INR",
  };
}

/**
 * Returns current subscription info for an institution.
 */
export async function getInstitutionSubscription(institutionId: string) {
  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.institutionId, institutionId))
    .limit(1);
  return sub ?? null;
}

/**
 * Cancels subscription at period end.
 */
export async function cancelSubscription(institutionId: string) {
  const sub = await getInstitutionSubscription(institutionId);
  if (!sub) throw notFound("Subscription");

  if (isRazorpayLive() && sub.razorpaySubscriptionId && !sub.razorpaySubscriptionId.startsWith("sub_test_")) {
    try {
      const rzp = getRazorpayClient();
      await rzp.subscriptions.cancel(sub.razorpaySubscriptionId, true);
    } catch {
      // Continue to update local record
    }
  }

  const [updated] = await db
    .update(subscriptions)
    .set({
      cancelAtPeriodEnd: true,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.id, sub.id))
    .returning();

  return updated;
}

/**
 * Resumes subscription (cancels pending cancellation).
 */
export async function resumeSubscription(institutionId: string) {
  const sub = await getInstitutionSubscription(institutionId);
  if (!sub) throw notFound("Subscription");

  const [updated] = await db
    .update(subscriptions)
    .set({
      cancelAtPeriodEnd: false,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.id, sub.id))
    .returning();

  return updated;
}

/**
 * Lists invoices for an institution.
 */
export async function listInvoices(institutionId: string) {
  return db
    .select()
    .from(invoices)
    .where(eq(invoices.institutionId, institutionId))
    .orderBy(desc(invoices.issuedAt));
}

/**
 * Fetches an invoice by ID.
 */
export async function getInvoice(invoiceId: string) {
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  return inv ?? null;
}

/**
 * Generates a clean PDF invoice using jsPDF.
 */
export async function generateInvoicePdf(invoiceId: string): Promise<Buffer> {
  const inv = await getInvoice(invoiceId);
  if (!inv) throw notFound("Invoice");

  const [inst] = await db.select().from(institutions).where(eq(institutions.id, inv.institutionId)).limit(1);
  if (!inst) throw notFound("Institution");

  const plan = await getPlan(inst.plan);

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const totalPaise = inv.amountPaise;
  const gstPaise = inv.gstPaise || extractGstFromTotal(totalPaise);
  const basePaise = totalPaise - gstPaise;

  const totalInr = (totalPaise / 100).toFixed(2);
  const gstInr = (gstPaise / 100).toFixed(2);
  const baseInr = (basePaise / 100).toFixed(2);
  const cgstInr = (gstPaise / 200).toFixed(2);
  const sgstInr = (gstPaise / 200).toFixed(2);

  const invoiceNumber = `INV-${inv.id.slice(0, 8).toUpperCase()}`;
  const issueDate = new Date(inv.issuedAt).toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  // Colors
  const primaryColor = [30, 41, 59]; // slate-800
  const mutedColor = [100, 116, 139]; // slate-500
  const lineColor = [226, 232, 240]; // slate-200

  // 1. Header
  doc.setFontSize(22);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("LECTURELENS", 20, 25);

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
  doc.text("AI Classroom & Lecture Intelligence Platform", 20, 31);

  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("TAX INVOICE / RECEIPT", 140, 25);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
  doc.text(`Invoice No: ${invoiceNumber}`, 140, 31);
  doc.text(`Date: ${issueDate}`, 140, 36);
  doc.text(`Status: ${inv.status.toUpperCase()}`, 140, 41);

  // Divider
  doc.setDrawColor(lineColor[0], lineColor[1], lineColor[2]);
  doc.setLineWidth(0.5);
  doc.line(20, 48, 190, 48);

  // 2. Supplier & Billed To
  // Supplier
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("SUPPLIER:", 20, 56);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
  doc.text("LectureLens Technologies Pvt. Ltd.", 20, 62);
  doc.text("GSTIN: 29AABCU9603R1ZM", 20, 67);
  doc.text("Bangalore, Karnataka, India - 560001", 20, 72);
  doc.text("support@lecturelens.dev", 20, 77);

  // Billed To
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("BILLED TO:", 110, 56);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
  doc.text(inst.name, 110, 62);
  if (inst.gstin) {
    doc.text(`GSTIN: ${inst.gstin}`, 110, 67);
  } else {
    doc.text("GSTIN: Unregistered Consumer", 110, 67);
  }

  const addr = inst.billingAddress;
  if (addr?.line1) {
    doc.text(`${addr.line1}${addr.line2 ? `, ${addr.line2}` : ""}`, 110, 72);
    doc.text(`${addr.city || ""}, ${addr.state || ""} ${addr.postalCode || ""}`, 110, 77);
  } else {
    doc.text("Address: On file", 110, 72);
  }

  // 3. Line Items Table Header
  const tableY = 90;
  doc.setFillColor(248, 250, 252); // slate-50
  doc.rect(20, tableY, 170, 8, "F");

  doc.setFontSize(9);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("Description", 25, tableY + 5.5);
  doc.text("SAC Code", 95, tableY + 5.5);
  doc.text("Base (INR)", 135, tableY + 5.5);
  doc.text("Total (INR)", 165, tableY + 5.5);

  // Table Row
  const rowY = tableY + 12;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text(`LectureLens ${plan?.name ?? "Subscription"} (Monthly)`, 25, rowY);
  doc.text("998434", 95, rowY); // SAC for cloud SaaS
  doc.text(`₹${baseInr}`, 135, rowY);
  doc.text(`₹${totalInr}`, 165, rowY);

  doc.line(20, rowY + 6, 190, rowY + 6);

  // 4. Tax Breakdown Table
  const calcY = rowY + 16;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);

  doc.text("Taxable Amount (Base):", 110, calcY);
  doc.text(`₹${baseInr}`, 165, calcY);

  doc.text("CGST (9.0%):", 110, calcY + 6);
  doc.text(`₹${cgstInr}`, 165, calcY + 6);

  doc.text("SGST (9.0%):", 110, calcY + 12);
  doc.text(`₹${sgstInr}`, 165, calcY + 12);

  doc.text("Total Tax (18% GST):", 110, calcY + 18);
  doc.text(`₹${gstInr}`, 165, calcY + 18);

  doc.line(110, calcY + 22, 190, calcY + 22);

  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
  doc.text("Total Amount Paid:", 110, calcY + 28);
  doc.text(`₹${totalInr}`, 165, calcY + 28);

  // 5. Payment details footer
  const footerY = calcY + 45;
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(mutedColor[0], mutedColor[1], mutedColor[2]);
  doc.text(`Payment Gateway Reference: ${inv.razorpayPaymentId ?? "Direct / Trial Settlement"}`, 20, footerY);
  doc.text("This is a computer-generated tax invoice. No signature required.", 20, footerY + 5);

  return Buffer.from(doc.output("arraybuffer"));
}

/**
 * Validates the Razorpay webhook signature.
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signature: string,
  secret?: string,
): boolean {
  const webhookSecret = secret || process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) {
    console.error("RAZORPAY_WEBHOOK_SECRET is unset or missing.");
    throw new Error("RAZORPAY_WEBHOOK_SECRET is not configured");
  }
  try {
    const expected = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
    const expectedBuf = Buffer.from(expected, "utf8");
    const signatureBuf = Buffer.from(signature, "utf8");
    if (expectedBuf.length !== signatureBuf.length) {
      return false;
    }
    return timingSafeEqual(expectedBuf, signatureBuf);
  } catch {
    return false;
  }
}

export type RazorpayWebhookEvent = {
  event: string;
  payload: {
    subscription?: {
      entity: {
        id: string;
        plan_id?: string;
        status: string;
        current_end?: number;
        notes?: Record<string, unknown>;
      };
    };
    payment?: {
      entity: {
        id: string;
        amount: number; // in paise
        status: string;
        notes?: Record<string, unknown>;
      };
    };
    invoice?: {
      entity: {
        id: string;
        payment_id?: string;
        amount: number;
        status: string;
      };
    };
  };
};

/**
 * Handles incoming Razorpay webhook events idempotently.
 */
export async function handleRazorpayWebhook(
  event: RazorpayWebhookEvent,
  rawBody: string,
  signature: string,
  secret?: string,
) {
  // 1. Verify signature
  const isValid = verifyRazorpayWebhookSignature(rawBody, signature, secret);
  if (!isValid) {
    throw new AppError("BAD_REQUEST", "Invalid Razorpay webhook signature.");
  }

  const eventName = event.event;
  const subEntity = event.payload.subscription?.entity;
  const payEntity = event.payload.payment?.entity;

  // 2. Identify institution and plan
  const institutionId =
    (subEntity?.notes?.institutionId as string | undefined) ||
    (payEntity?.notes?.institutionId as string | undefined) ||
    (subEntity?.notes?.institution_id as string | undefined) ||
    (payEntity?.notes?.institution_id as string | undefined);

  const planKey =
    (subEntity?.notes?.planKey as string | undefined) ||
    (payEntity?.notes?.planKey as string | undefined) ||
    (subEntity?.notes?.plan_key as string | undefined) ||
    (payEntity?.notes?.plan_key as string | undefined);

  // 3. Idempotency Check on Payment ID
  const paymentId = payEntity?.id || event.payload.invoice?.entity?.payment_id;
  if (paymentId) {
    const [existingInvoice] = await db
      .select({ id: invoices.id })
      .from(invoices)
      .where(eq(invoices.razorpayPaymentId, paymentId))
      .limit(1);

    if (existingInvoice) {
      return { handled: true, duplicate: true, invoiceId: existingInvoice.id };
    }
  }

  // 4. Handle Subscription Activated or Charged
  if (eventName === "subscription.charged" || eventName === "subscription.activated" || eventName === "payment.captured") {
    let targetInstId = institutionId;

    // Look up institution by subscription id if not in notes
    if (!targetInstId && subEntity?.id) {
      const [existingSub] = await db
        .select({ institutionId: subscriptions.institutionId })
        .from(subscriptions)
        .where(eq(subscriptions.razorpaySubscriptionId, subEntity.id))
        .limit(1);
      targetInstId = existingSub?.institutionId;
    }

    if (!targetInstId) {
      return { handled: false, error: "No matching institution found for webhook event." };
    }

    let [existingSub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.institutionId, targetInstId))
      .limit(1);

    if (!existingSub && subEntity?.id) {
      const [bySubId] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.razorpaySubscriptionId, subEntity.id))
        .limit(1);
      if (bySubId) {
        existingSub = bySubId;
      }
    }

    const effectivePlanKey = planKey || existingSub?.planKey;
    if (!effectivePlanKey) {
      return { handled: false, error: "No plan found for webhook event or subscription." };
    }

    const plan = await getPlan(effectivePlanKey);

    // Update Subscription record
    const periodEnd = subEntity?.current_end
      ? new Date(subEntity.current_end * 1000)
      : new Date(Date.now() + 30 * 24 * 3600 * 1000);

    if (existingSub) {
      await db
        .update(subscriptions)
        .set({
          planKey: effectivePlanKey,
          razorpaySubscriptionId: subEntity?.id || existingSub.razorpaySubscriptionId,
          status: "active",
          currentPeriodEnd: periodEnd,
          cancelAtPeriodEnd: false,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, existingSub.id));
    } else {
      await db.insert(subscriptions).values({
        institutionId: targetInstId,
        planKey: effectivePlanKey,
        razorpaySubscriptionId: subEntity?.id,
        status: "active",
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: false,
      });
    }

    // Update Institution status, plan, and limits
    await db
      .update(institutions)
      .set({
        plan: (plan?.key as "free" | "pro" | "campus") ?? (effectivePlanKey as "free" | "pro" | "campus"),
        status: "active",
        seatLimit: plan?.seatLimit ?? 150,
        aiMinutesLimit: plan?.aiMinutesLimit ?? 1800,
        updatedAt: new Date(),
      })
      .where(eq(institutions.id, targetInstId));

    // Record Invoice if payment exists
    if (paymentId && payEntity) {
      const totalAmountPaise = payEntity.amount;
      const gstPaise = extractGstFromTotal(totalAmountPaise);

      const [newInvoice] = await db
        .insert(invoices)
        .values({
          institutionId: targetInstId,
          razorpayPaymentId: paymentId,
          amountPaise: totalAmountPaise,
          gstPaise,
          status: "paid",
          issuedAt: new Date(),
        })
        .returning();

      // Optionally generate & save PDF asset
      try {
        const pdfBuf = await generateInvoicePdf(newInvoice.id);
        const asset = await storeFile({
          institutionId: targetInstId,
          kind: "export",
          body: pdfBuf,
          contentType: "application/pdf",
          originalName: `invoice-${newInvoice.id.slice(0, 8)}.pdf`,
          extension: "pdf",
        });
        if (asset?.id) {
          await db
            .update(invoices)
            .set({ pdfAssetId: asset.id })
            .where(eq(invoices.id, newInvoice.id));
        }
      } catch {
        // Storage failure doesn't roll back payment record
      }

      return { handled: true, invoiceId: newInvoice.id };
    }

    return { handled: true };
  }

  // 5. Handle Cancellation
  if (eventName === "subscription.cancelled") {
    if (subEntity?.id) {
      const [existingSub] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.razorpaySubscriptionId, subEntity.id))
        .limit(1);

      if (existingSub) {
        await db
          .update(subscriptions)
          .set({ status: "cancelled", cancelAtPeriodEnd: false, updatedAt: new Date() })
          .where(eq(subscriptions.id, existingSub.id));

        await db
          .update(institutions)
          .set({ status: "cancelled", updatedAt: new Date() })
          .where(eq(institutions.id, existingSub.institutionId));
      }
    }
    return { handled: true, status: "cancelled" };
  }

  // 6. Handle Payment Failed / Halted
  if (eventName === "subscription.halted" || eventName === "payment.failed") {
    if (institutionId) {
      await db
        .update(institutions)
        .set({ status: "past_due", updatedAt: new Date() })
        .where(eq(institutions.id, institutionId));
    }
    return { handled: true, status: "past_due" };
  }

  // 7. Handle Paused / Resumed
  if (eventName === "subscription.paused" && subEntity?.id) {
    await db
      .update(subscriptions)
      .set({ status: "paused", updatedAt: new Date() })
      .where(eq(subscriptions.razorpaySubscriptionId, subEntity.id));
    return { handled: true, status: "paused" };
  }

  if (eventName === "subscription.resumed" && subEntity?.id) {
    await db
      .update(subscriptions)
      .set({ status: "active", updatedAt: new Date() })
      .where(eq(subscriptions.razorpaySubscriptionId, subEntity.id));
    return { handled: true, status: "active" };
  }

  return { handled: true, unhandledEvent: eventName };
}
