import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { handleRazorpayWebhook } from "@lecturelens/core/services/billing";

export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const h = await headers();
    const signature = h.get("x-razorpay-signature");

    if (!signature) {
      return NextResponse.json({ error: "Missing x-razorpay-signature header" }, { status: 400 });
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const result = await handleRazorpayWebhook(payload, rawBody, signature);
    return NextResponse.json({ ok: true, result });
  } catch (err: any) {
    if (err?.code === "BAD_REQUEST") {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: err?.message || "Internal server error" },
      { status: 500 },
    );
  }
}
