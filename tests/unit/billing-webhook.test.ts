import { describe, expect, it, vi } from "vitest";
import { createHmac, randomUUID } from "node:crypto";
import { db } from "@lecturelens/db";
import { institutions, invoices, subscriptions } from "@lecturelens/db/schema";
import { eq } from "drizzle-orm";
import {
  handleRazorpayWebhook,
  verifyRazorpayWebhookSignature,
} from "@lecturelens/core/services/billing";
import { envSchema } from "@lecturelens/core/env";
import { POST } from "../../apps/web/src/app/api/webhooks/razorpay/route";

describe("Razorpay webhook signature & secret security", () => {
  const secret = "test_webhook_secret_key_98765";

  it("verifies valid HMAC SHA256 signature using timingSafeEqual", () => {
    const rawBody = JSON.stringify({ event: "payment.captured", id: "pay_1" });
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex");

    expect(verifyRazorpayWebhookSignature(rawBody, signature, secret)).toBe(true);
  });

  it("rejects a bad signature", () => {
    const rawBody = JSON.stringify({ event: "payment.captured", id: "pay_1" });
    const wrongSignature = createHmac("sha256", "different_secret").update(rawBody).digest("hex");

    expect(verifyRazorpayWebhookSignature(rawBody, wrongSignature, secret)).toBe(false);
    expect(verifyRazorpayWebhookSignature(rawBody, "completely_invalid_len", secret)).toBe(false);
    expect(verifyRazorpayWebhookSignature(rawBody, "a".repeat(64), secret)).toBe(false);
  });

  it("rejects with an error and logs when RAZORPAY_WEBHOOK_SECRET is missing", () => {
    const originalEnv = process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const rawBody = JSON.stringify({ event: "payment.captured" });
      expect(() => verifyRazorpayWebhookSignature(rawBody, "dummy_sig")).toThrow(
        "RAZORPAY_WEBHOOK_SECRET is not configured",
      );
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
      if (originalEnv !== undefined) {
        process.env.RAZORPAY_WEBHOOK_SECRET = originalEnv;
      }
    }
  });

  it("webhook route returns 400 on bad signature", async () => {
    const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;

    try {
      const rawBody = JSON.stringify({ event: "payment.captured" });
      const badReq = new Request("http://localhost:3000/api/webhooks/razorpay", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-razorpay-signature": "bad_sig",
        },
        body: rawBody,
      });

      const res = await POST(badReq);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid Razorpay webhook signature");
    } finally {
      if (originalSecret !== undefined) {
        process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
      } else {
        delete process.env.RAZORPAY_WEBHOOK_SECRET;
      }
    }
  });

  it("webhook route rejects with 500 and generic message when secret is missing", async () => {
    const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const rawBody = JSON.stringify({ event: "payment.captured" });
      const req = new Request("http://localhost:3000/api/webhooks/razorpay", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-razorpay-signature": "some_sig",
        },
        body: rawBody,
      });

      const res = await POST(req);
      expect(res.status).toBe(500);
      const data = await res.json();
      // Must NOT leak internal err.message
      expect(data.error).toBe("Webhook processing failed");
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
      if (originalSecret !== undefined) {
        process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
      }
    }
  });
});

describe("Razorpay webhook plan handling & tenant safety", () => {
  const secret = "test_webhook_secret_key_98765";

  it("does not upgrade tenant and returns { handled: false } when no plan exists anywhere", async () => {
    const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;

    try {
      const instId = randomUUID();
      await db.insert(institutions).values({
        id: instId,
        name: "No Plan College",
        slug: `noplan-${instId.slice(0, 8)}`,
        plan: "free",
        status: "active",
      });

      const subId = `sub_noplan_${randomUUID().slice(0, 8)}`;
      const paymentId = `pay_noplan_${randomUUID().slice(0, 8)}`;

      // Event with notes that do NOT contain planKey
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
                // planKey is deliberately omitted!
              },
            },
          },
          payment: {
            entity: {
              id: paymentId,
              amount: 500000,
              status: "captured",
              notes: {
                institutionId: instId,
                // planKey omitted here as well!
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(event);
      const signature = createHmac("sha256", secret).update(rawBody).digest("hex");

      const result = await handleRazorpayWebhook(event as any, rawBody, signature);
      expect(result.handled).toBe(false);

      // Verify the tenant was NOT upgraded to pro
      const [inst] = await db.select().from(institutions).where(eq(institutions.id, instId));
      expect(inst.plan).toBe("free");

      // Verify no subscription row was created
      const subs = await db.select().from(subscriptions).where(eq(subscriptions.institutionId, instId));
      expect(subs.length).toBe(0);
    } finally {
      if (originalSecret !== undefined) {
        process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
      } else {
        delete process.env.RAZORPAY_WEBHOOK_SECRET;
      }
    }
  });

  it("uses existing subscription plan when notes are missing planKey", async () => {
    const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;

    try {
      const instId = randomUUID();
      await db.insert(institutions).values({
        id: instId,
        name: "Existing Sub College",
        slug: `exist-${instId.slice(0, 8)}`,
        plan: "free",
        status: "trial",
      });

      const subId = `sub_exist_${randomUUID().slice(0, 8)}`;
      const paymentId = `pay_exist_${randomUUID().slice(0, 8)}`;

      // Existing subscription record with planKey: "campus"
      await db.insert(subscriptions).values({
        institutionId: instId,
        planKey: "campus",
        razorpaySubscriptionId: subId,
        status: "trialing",
      });

      // Webhook event with NO planKey in notes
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
              },
            },
          },
          payment: {
            entity: {
              id: paymentId,
              amount: 1500000,
              status: "captured",
              notes: {
                institutionId: instId,
              },
            },
          },
        },
      };

      const rawBody = JSON.stringify(event);
      const signature = createHmac("sha256", secret).update(rawBody).digest("hex");

      const result = await handleRazorpayWebhook(event as any, rawBody, signature);
      expect(result.handled).toBe(true);

      // Verify the tenant was upgraded to the existing subscription's plan ("campus"), NOT default "pro"
      const [inst] = await db.select().from(institutions).where(eq(institutions.id, instId));
      expect(inst.plan).toBe("campus");
      expect(inst.status).toBe("active");
    } finally {
      if (originalSecret !== undefined) {
        process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
      } else {
        delete process.env.RAZORPAY_WEBHOOK_SECRET;
      }
    }
  });

  it("is idempotent when receiving duplicate payment id", async () => {
    const originalSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;

    try {
      const instId = randomUUID();
      await db.insert(institutions).values({
        id: instId,
        name: "Idempotency College",
        slug: `idem-${instId.slice(0, 8)}`,
        plan: "free",
        status: "trial",
      });

      const paymentId = `pay_idem_${randomUUID().slice(0, 8)}`;
      const subId = `sub_idem_${randomUUID().slice(0, 8)}`;

      const event = {
        event: "payment.captured",
        payload: {
          subscription: {
            entity: {
              id: subId,
              status: "active",
              notes: { institutionId: instId, planKey: "pro" },
            },
          },
          payment: {
            entity: {
              id: paymentId,
              amount: 589882,
              status: "captured",
              notes: { institutionId: instId, planKey: "pro" },
            },
          },
        },
      };

      const rawBody = JSON.stringify(event);
      const signature = createHmac("sha256", secret).update(rawBody).digest("hex");

      // First call
      const first = await handleRazorpayWebhook(event as any, rawBody, signature);
      expect(first.handled).toBe(true);
      expect(first.invoiceId).toBeDefined();

      // Second call with same payment ID
      const second = await handleRazorpayWebhook(event as any, rawBody, signature);
      expect(second.handled).toBe(true);
      expect(second.duplicate).toBe(true);
      expect(second.invoiceId).toBe(first.invoiceId);

      // Ensure only 1 invoice in the database
      const invs = await db.select().from(invoices).where(eq(invoices.razorpayPaymentId, paymentId));
      expect(invs.length).toBe(1);
    } finally {
      if (originalSecret !== undefined) {
        process.env.RAZORPAY_WEBHOOK_SECRET = originalSecret;
      } else {
        delete process.env.RAZORPAY_WEBHOOK_SECRET;
      }
    }
  });
});

describe("Environment schema Razorpay validation", () => {
  const baseValidEnv = {
    DATABASE_URL: "postgres://postgres:postgres@localhost:5432/lecturelens_test",
    AUTH_SECRET: "12345678901234567890123456789012",
  };

  it("allows optional Razorpay keys in development mode", () => {
    const parsed = envSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "development",
      BILLING_ENABLED: "true",
    });
    expect(parsed.success).toBe(true);
  });

  it("allows missing Razorpay keys in production when billing is disabled", () => {
    const parsed = envSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "production",
      BILLING_ENABLED: "false",
      SPEECH_TO_TEXT_PROVIDER: "local-whisper",
      LLM_PROVIDER: "ollama",
      OCR_PROVIDER: "openai-compatible",
      OCR_API_KEY: "dummy-key",
      LLM_API_KEY: "dummy-key",
    });
    expect(parsed.success).toBe(true);
  });

  it("requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET in production when billing is enabled", () => {
    const parsed = envSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "production",
      BILLING_ENABLED: "true",
      SPEECH_TO_TEXT_PROVIDER: "local-whisper",
      LLM_PROVIDER: "ollama",
      OCR_PROVIDER: "openai-compatible",
      OCR_API_KEY: "dummy-key",
      LLM_API_KEY: "dummy-key",
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => i.path.join("."));
      expect(issues).toContain("RAZORPAY_KEY_ID");
      expect(issues).toContain("RAZORPAY_KEY_SECRET");
      expect(issues).toContain("RAZORPAY_WEBHOOK_SECRET");
    }
  });

  it("succeeds in production when billing is enabled and all Razorpay keys are provided", () => {
    const parsed = envSchema.safeParse({
      ...baseValidEnv,
      NODE_ENV: "production",
      BILLING_ENABLED: "true",
      RAZORPAY_KEY_ID: "rzp_live_test123",
      RAZORPAY_KEY_SECRET: "rzp_secret_test456",
      RAZORPAY_WEBHOOK_SECRET: "rzp_whsec_test789",
      SPEECH_TO_TEXT_PROVIDER: "local-whisper",
      LLM_PROVIDER: "ollama",
      OCR_PROVIDER: "openai-compatible",
      OCR_API_KEY: "dummy-key",
      LLM_API_KEY: "dummy-key",
    });

    expect(parsed.success).toBe(true);
  });
});
