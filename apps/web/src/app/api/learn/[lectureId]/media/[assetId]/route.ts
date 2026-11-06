import { NextResponse } from "next/server";
import { storage } from "@/lib/storage";
import { learnHandler } from "@/server/learn-api";
import { studentAsset } from "@/server/services/learning";

/** Slide decks and board page images for a published lecture, via a short-lived signed URL. */
export const GET = learnHandler<{ lectureId: string; assetId: string }>(async ({ req, access, params }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.assetId)) return NextResponse.json({ ok: false }, { status: 404 });
  const asset = await studentAsset(access, params.assetId);
  const url = await storage().signedUrl(asset.storageKey, { expiresInSec: 300, contentType: asset.contentType });
  const res = NextResponse.redirect(new URL(url, req.url), 302);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
});
