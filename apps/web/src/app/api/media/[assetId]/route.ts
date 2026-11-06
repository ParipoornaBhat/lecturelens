import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { fileAssets } from "@/db/schema";
import { storage } from "@/lib/storage";
import { apiHandler } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";

/**
 * Authorised access to a private file. Checks institution + lecture access, then redirects to a
 * short-lived signed URL. Guessing an asset id is useless without access to its lecture.
 */
export const GET = apiHandler<{ assetId: string }>(async ({ req, user, params }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.assetId)) throw new AppError("NOT_FOUND", "File not found");
  const [asset] = await db.select().from(fileAssets).where(eq(fileAssets.id, params.assetId));
  if (!asset || asset.deletedAt || asset.institutionId !== user.institutionId) throw new AppError("NOT_FOUND", "File not found");

  if (asset.lectureSessionId) {
    // Students get access through published content in Phase 4; for now staff only.
    await getLectureForUser(user, asset.lectureSessionId, "review");
  } else if (asset.kind !== "avatar") {
    throw new AppError("NOT_FOUND", "File not found");
  }

  const download = req.nextUrl.searchParams.get("download") === "1";
  const url = await storage().signedUrl(asset.storageKey, {
    expiresInSec: 300,
    contentType: asset.contentType,
    downloadName: download ? asset.originalName ?? `file-${asset.id.slice(0, 8)}` : undefined,
  });
  const res = NextResponse.redirect(new URL(url, req.url), 302);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
});
