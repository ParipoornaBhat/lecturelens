import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { queueStats } from "@/lib/queue";

/** Liveness/readiness probe: database reachability and queue depth. */
export async function GET() {
  const started = Date.now();
  try {
    await db.execute(sql`select 1`);
    const queues = await queueStats();
    const queued = queues.filter((q) => q.status === "queued").reduce((a, q) => a + q.count, 0);
    const failed = queues.filter((q) => q.status === "failed").reduce((a, q) => a + q.count, 0);
    return NextResponse.json({ status: "ok", db: "ok", latencyMs: Date.now() - started, queue: { queued, failed } });
  } catch (err) {
    return NextResponse.json({ status: "error", db: "unreachable", error: (err as Error).message }, { status: 503 });
  }
}
