import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { db } from "@lecturelens/db";
import { institutions, invoices, plans, subscriptions, usageCounters, users } from "@lecturelens/db/schema";
import { eq } from "drizzle-orm";
import {
  calculateGst,
  extractGstFromTotal,
  generateInvoicePdf,
  handleRazorpayWebhook,
  verifyRazorpayWebhookSignature,
} from "@lecturelens/core/services/billing";
import { assertWithinLimits, getCurrentMonthKey } from "@lecturelens/core/services/limits";

describe("Billing limits & usage controls", () => {
  it("allows actions when within plan limits", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "Limits Test College",
      slug: `limits-${instId.slice(0, 8)}`,
      plan: "pro",
      status: "active",
      seatLimit: 100,
      aiMinutesLimit: 500,
    });

    const res = await assertWithinLimits(instId, "seats");
    expect(res.ok).toBe(true);
    expect(res.limit).toBe(100);

    const aiRes = await assertWithinLimits(instId, "ai_minutes");
    expect(aiRes.ok).toBe(true);
    expect(aiRes.limit).toBe(500);

    const storageRes = await assertWithinLimits(instId, "storage");
    expect(storageRes.ok).toBe(true);
  });

  it("blocks when seat limit is exceeded with friendly AppError and upgrade link", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "Seat Test College",
      slug: `seat-${instId.slice(0, 8)}`,
      plan: "free",
      status: "active",
      seatLimit: 2,
    });

    // Add 2 active users to hit the limit
    for (let i = 0; i < 2; i++) {
      await db.insert(users).values({
        institutionId: instId,
        email: `seat-${i}-${instId.slice(0, 6)}@test.dev`,
        status: "active",
      });
    }

    try {
      await assertWithinLimits(instId, "seats", 1);
      expect.unreachable("Should have thrown limit error");
    } catch (err: any) {
      expect(err.code).toBe("FORBIDDEN");
      expect(err.message).toContain("Seat limit reached");
      expect(err.details?.upgradeUrl).toBe("/admin/billing");
    }
  });

  it("blocks when AI audio transcription minutes are exceeded", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "AI Audio Test College",
      slug: `ai-audio-${instId.slice(0, 8)}`,
      plan: "free",
      status: "active",
      aiMinutesLimit: 60, // 60 minutes
    });

    const monthKey = getCurrentMonthKey();
    await db.insert(usageCounters).values({
      institutionId: instId,
      month: monthKey,
      audioSeconds: 60 * 60, // 60 minutes used
    });

    try {
      await assertWithinLimits(instId, "ai_minutes", 1);
      expect.unreachable("Should have thrown AI minutes limit error");
    } catch (err: any) {
      expect(err.code).toBe("FORBIDDEN");
      expect(err.message).toContain("Monthly AI audio limit reached");
      expect(err.details?.upgradeUrl).toBe("/admin/billing");
    }
  });

  it("blocks when institution is suspended or trial expired", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "Suspended College",
      slug: `suspended-${instId.slice(0, 8)}`,
      plan: "free",
      status: "suspended",
    });

    await expect(assertWithinLimits(instId, "seats")).rejects.toThrow("suspended");

    const expiredId = randomUUID();
    await db.insert(institutions).values({
      id: expiredId,
      name: "Expired College",
      slug: `expired-${expiredId.slice(0, 8)}`,
      plan: "pro",
      status: "trial",
      trialEndsAt: new Date(Date.now() - 24 * 3600 * 1000), // yesterday
    });

    await expect(assertWithinLimits(expiredId, "seats")).rejects.toThrow("ended");
  });
});

describe("Razorpay GST calculation & webhook signature", () => {
  const secret = "test_webhook_secret_key_12345";

  it("correctly calculates 18% GST and extracts GST from total", () => {
    const basePaise = 499900; // ₹4,999
    const gstPaise = calculateGst(basePaise);
    expect(gstPaise).toBe(89982); // 18% of 499900

    const totalPaise = basePaise + gstPaise; // 589882
    const extracted = extractGstFromTotal(totalPaise);
    expect(extracted).toBe(89982);
  });

  it("verifies valid Razorpay HMAC SHA256 webhook signatures", () => {
    const body = JSON.stringify({ event: "payment.captured", id: "pay_123" });
    const validSignature = createHmac("sha256", secret).update(body).digest("hex");

    expect(verifyRazorpayWebhookSignature(body, validSignature, secret)).toBe(true);
  });

  it("rejects tampered body or invalid webhook signature", () => {
    const body = JSON.stringify({ event: "payment.captured", id: "pay_123" });
    const tampered = JSON.stringify({ event: "payment.captured", id: "pay_999" });
    const validSignature = createHmac("sha256", secret).update(body).digest("hex");

    expect(verifyRazorpayWebhookSignature(tampered, validSignature, secret)).toBe(false);
    expect(verifyRazorpayWebhookSignature(body, "invalid_signature", secret)).toBe(false);
  });
});

describe("Razorpay webhook event handling & idempotency", () => {
  const secret = "rzp_webhook_secret_test";
  const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  beforeAll(() => {
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;
  });

  afterAll(() => {
    if (originalSecret !== undefined) {
      process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
    } else {
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
    }
  });

  it("handles subscription.charged and updates institution, subscription and invoice", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "Razorpay Webhook College",
      slug: `rzp-${instId.slice(0, 8)}`,
      plan: "free",
      status: "trial",
    });

    const paymentId = `pay_test_${randomUUID().slice(0, 8)}`;
    const subId = `sub_test_${randomUUID().slice(0, 8)}`;

    const event = {
      event: "subscription.charged",
      payload: {
        subscription: {
          entity: {
            id: subId,
            status: "active",
            current_end: Math.floor(Date.now() / 1000) + 30 * 86400,
            notes: {
              institutionId: instId,
              planKey: "pro",
            },
          },
        },
        payment: {
          entity: {
            id: paymentId,
            amount: 589882, // ₹5,898.82 incl. 18% GST
            status: "captured",
            notes: {
              institutionId: instId,
              planKey: "pro",
            },
          },
        },
      },
    };

    const rawBody = JSON.stringify(event);
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex");

    const result = await handleRazorpayWebhook(event as any, rawBody, signature);
    expect(result.handled).toBe(true);
    expect(result.invoiceId).toBeDefined();

    // Verify institution status & plan updated
    const [inst] = await db.select().from(institutions).where(eq(institutions.id, instId));
    expect(inst.plan).toBe("pro");
    expect(inst.status).toBe("active");

    // Verify subscription updated
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.institutionId, instId));
    expect(sub.status).toBe("active");
    expect(sub.planKey).toBe("pro");

    // Verify invoice created with 18% GST split
    const [inv] = await db.select().from(invoices).where(eq(invoices.razorpayPaymentId, paymentId));
    expect(inv).toBeDefined();
    expect(inv.amountPaise).toBe(589882);
    expect(inv.gstPaise).toBe(89982);
    expect(inv.status).toBe("paid");

    // Idempotency: replay the same event
    const secondResult = await handleRazorpayWebhook(event as any, rawBody, signature);
    expect(secondResult.handled).toBe(true);
    expect(secondResult.duplicate).toBe(true);

    // Verify no second invoice was inserted
    const invCount = await db.select().from(invoices).where(eq(invoices.razorpayPaymentId, paymentId));
    expect(invCount.length).toBe(1);
  });

  it("handles subscription.cancelled and payment.failed events", async () => {
    const instId = randomUUID();
    const subId = `sub_cancel_${randomUUID().slice(0, 8)}`;

    await db.insert(institutions).values({
      id: instId,
      name: "Cancellation Test College",
      slug: `cancel-${instId.slice(0, 8)}`,
      plan: "pro",
      status: "active",
    });

    await db.insert(subscriptions).values({
      institutionId: instId,
      planKey: "pro",
      razorpaySubscriptionId: subId,
      status: "active",
    });

    // Cancel event
    const cancelEvent = {
      event: "subscription.cancelled",
      payload: {
        subscription: {
          entity: {
            id: subId,
            status: "cancelled",
          },
        },
      },
    };
    const cancelBody = JSON.stringify(cancelEvent);
    const cancelSig = createHmac("sha256", secret).update(cancelBody).digest("hex");

    const cancelResult = await handleRazorpayWebhook(cancelEvent as any, cancelBody, cancelSig);
    expect(cancelResult.handled).toBe(true);

    const [inst] = await db.select().from(institutions).where(eq(institutions.id, instId));
    expect(inst.status).toBe("cancelled");

    // Payment failed event
    const failEvent = {
      event: "payment.failed",
      payload: {
        payment: {
          entity: {
            id: "pay_fail_1",
            amount: 589882,
            status: "failed",
            notes: { institutionId: instId },
          },
        },
      },
    };
    const failBody = JSON.stringify(failEvent);
    const failSig = createHmac("sha256", secret).update(failBody).digest("hex");

    await handleRazorpayWebhook(failEvent as any, failBody, failSig);
    const [pastDueInst] = await db.select().from(institutions).where(eq(institutions.id, instId));
    expect(pastDueInst.status).toBe("past_due");
  });

  it("generates a valid PDF invoice with jsPDF", async () => {
    const instId = randomUUID();
    await db.insert(institutions).values({
      id: instId,
      name: "PDF Invoice College",
      slug: `pdf-${instId.slice(0, 8)}`,
      plan: "pro",
      status: "active",
      gstin: "29AABCU9603R1ZM",
      billingAddress: {
        line1: "MG Road Campus",
        city: "Bangalore",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
    });

    const [inv] = await db
      .insert(invoices)
      .values({
        institutionId: instId,
        razorpayPaymentId: "pay_sample_12345",
        amountPaise: 589882,
        gstPaise: 89982,
        status: "paid",
      })
      .returning();

    const pdfBuffer = await generateInvoicePdf(inv.id);
    expect(pdfBuffer).toBeDefined();
    expect(pdfBuffer.length).toBeGreaterThan(1000);
    // PDF header starts with %PDF
    expect(pdfBuffer.subarray(0, 4).toString("ascii")).toBe("%PDF");
  });
});
