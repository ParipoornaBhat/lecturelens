import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, type Tx } from "@lecturelens/db";
import { usageCounters } from "@lecturelens/db/schema";

export interface UsageIncrements {
  aiRuns?: number;
  ocrPages?: number;
  audioSeconds?: number;
  storageBytes?: number;
}

export interface UsageStats {
  aiRuns: number;
  ocrPages: number;
  audioSeconds: number;
  storageBytes: number;
}

/**
 * Increment monthly usage counters for an institution atomically.
 */
export async function recordUsage(institutionId: string, inc: UsageIncrements, tx?: Tx): Promise<void> {
  if (!institutionId) return;
  const month = new Date().toISOString().slice(0, 7); // 'YYYY-MM'
  const aiRuns = Math.max(0, Math.round(inc.aiRuns ?? 0));
  const ocrPages = Math.max(0, Math.round(inc.ocrPages ?? 0));
  const audioSeconds = Math.max(0, Math.round(inc.audioSeconds ?? 0));
  const storageBytes = Math.max(0, Math.round(inc.storageBytes ?? 0));

  if (!aiRuns && !ocrPages && !audioSeconds && !storageBytes) return;

  await (tx ?? db)
    .insert(usageCounters)
    .values({
      institutionId,
      month,
      aiRuns,
      ocrPages,
      audioSeconds,
      storageBytes,
    })
    .onConflictDoUpdate({
      target: [usageCounters.institutionId, usageCounters.month],
      set: {
        aiRuns: sql`${usageCounters.aiRuns} + ${aiRuns}`,
        ocrPages: sql`${usageCounters.ocrPages} + ${ocrPages}`,
        audioSeconds: sql`${usageCounters.audioSeconds} + ${audioSeconds}`,
        storageBytes: sql`${usageCounters.storageBytes} + ${storageBytes}`,
        updatedAt: new Date(),
      },
    });
}

/**
 * Get monthly usage counters for an institution.
 */
export async function getUsage(institutionId: string, month?: string): Promise<UsageStats> {
  if (!institutionId) return { aiRuns: 0, ocrPages: 0, audioSeconds: 0, storageBytes: 0 };
  const targetMonth = month ?? new Date().toISOString().slice(0, 7);
  const [row] = await db
    .select({
      aiRuns: usageCounters.aiRuns,
      ocrPages: usageCounters.ocrPages,
      audioSeconds: usageCounters.audioSeconds,
      storageBytes: usageCounters.storageBytes,
    })
    .from(usageCounters)
    .where(and(eq(usageCounters.institutionId, institutionId), eq(usageCounters.month, targetMonth)));

  return {
    aiRuns: row?.aiRuns ?? 0,
    ocrPages: row?.ocrPages ?? 0,
    audioSeconds: row?.audioSeconds ?? 0,
    storageBytes: Number(row?.storageBytes ?? 0),
  };
}
