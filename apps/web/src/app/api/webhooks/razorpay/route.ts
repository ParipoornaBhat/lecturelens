import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { handleRazorpayWebhook, type RazorpayWebhookEvent } from "@lecturelens/core/services/billing";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    let signature = req.headers.get("x-razorpay-signature");
    if (!signature) {
      try {
        const h = await headers();
        signature = h.get("x-razorpay-signature");
      } catch {
        // Ignored if headers() called outside request scope
      }
    }

    if (!signature) {
      return NextResponse.json({ error: "Missing x-razorpay-signature header" }, { status: 400 });
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const result = await handleRazorpayWebhook(payload as unknown as RazorpayWebhookEvent, rawBody, signature);
    return NextResponse.json({ ok: true, result });
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    if (error?.code === "BAD_REQUEST") {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Razorpay webhook error:", err);
    return NextResponse.json(
      { error: "Webhook processing failed" },
      { status: 500 },
    );
  }
}
