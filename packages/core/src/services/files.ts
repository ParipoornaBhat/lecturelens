import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, type Tx } from "@lecturelens/db";
import { fileAssets } from "@lecturelens/db/schema";
import { storage } from "../storage";
import { assertWithinLimits } from "./limits";
import { recordUsage } from "./usage";

type FileKind = (typeof fileAssets.$inferInsert)["kind"];

/**
 * Store a binary in object storage and record its metadata. The storage key embeds a random
 * UUID so it can't be guessed; access always goes through `/api/media/[assetId]`.
 */
export async function storeFile(
  input: {
    institutionId: string;
    lectureSessionId?: string | null;
    kind: FileKind;
    body: Buffer;
    contentType: string;
    originalName?: string | null;
    uploadedById?: string | null;
    extension: string;
  },
  tx?: Tx,
) {
  await assertWithinLimits(input.institutionId, "storage", input.body.byteLength);
  const sha256 = createHash("sha256").update(input.body).digest("hex");
  const scope = input.lectureSessionId ? `lectures/${input.lectureSessionId}` : `institutions/${input.institutionId}`;
  const key = `${scope}/${input.kind}/${randomUUID()}.${input.extension.replace(/[^a-z0-9]/gi, "")}`;
  await storage().put(key, input.body, input.contentType);
  let row: typeof fileAssets.$inferSelect;
  try {
    [row] = await (tx ?? db)
      .insert(fileAssets)
      .values({
        institutionId: input.institutionId,
        lectureSessionId: input.lectureSessionId ?? null,
        kind: input.kind,
        storageKey: key,
        contentType: input.contentType,
        sizeBytes: input.body.byteLength,
        sha256,
        originalName: input.originalName?.slice(0, 255) ?? null,
        uploadedById: input.uploadedById ?? null,
      })
      .returning();
  } catch (err) {
    // No database row means nothing can ever reference the object: remove it instead of leaving an orphan.
    await storage().delete(key).catch(() => {});
    throw err;
  }
  await recordUsage(input.institutionId, { storageBytes: input.body.byteLength }, tx);
  return row;
}

export async function readFileAsset(assetId: string) {
  const [asset] = await db.select().from(fileAssets).where(eq(fileAssets.id, assetId)).limit(1);
  if (!asset || asset.deletedAt) return null;
  return { asset, body: await storage().getBuffer(asset.storageKey) };
}

/** Basic content sniffing so a renamed file can't masquerade as an allowed type. */
export function sniff(buf: Buffer): "webm" | "ogg" | "mp4" | "wav" | "png" | "jpeg" | "pdf" | "zip" | "unknown" {
  const hex = buf.subarray(0, 12).toString("hex");
  if (hex.startsWith("1a45dfa3")) return "webm";
  if (hex.startsWith("4f676753")) return "ogg";
  if (buf.subarray(4, 8).toString("ascii") === "ftyp") return "mp4";
  if (hex.startsWith("52494646") && buf.subarray(8, 12).toString("ascii") === "WAVE") return "wav";
  if (hex.startsWith("89504e47")) return "png";
  if (hex.startsWith("ffd8ff")) return "jpeg";
  if (hex.startsWith("25504446")) return "pdf";
  if (hex.startsWith("504b0304")) return "zip";
  return "unknown";
}
