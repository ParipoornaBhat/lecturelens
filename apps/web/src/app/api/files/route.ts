import { NextResponse, type NextRequest, connection } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { fileAssets } from "@/db/schema";
import { parseRange, streamingDriver, verifyLocalSignature } from "@/lib/storage";

/**
 * Serves stored files for signed, expiring URLs when the app streams files itself
 * (local disk in development, Cloudinary in production, where large files are stored in parts).
 * Supports HTTP Range requests so audio and video can seek.
 */
export async function GET(req: NextRequest) {
  await connection();
  const driver = streamingDriver();
  if (!driver) return new NextResponse("Not found", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const key = sp.get("k") ?? "";
  const expires = Number(sp.get("e"));
  const sig = sp.get("s") ?? "";
  const dl = sp.get("dl") ?? undefined;
  if (!key || !verifyLocalSignature(key, expires, sig, dl)) return new NextResponse("Link expired or invalid", { status: 403 });

  const [asset] = await db
    .select({ contentType: fileAssets.contentType, sizeBytes: fileAssets.sizeBytes, deletedAt: fileAssets.deletedAt })
    .from(fileAssets)
    .where(eq(fileAssets.storageKey, key));
  if (!asset || asset.deletedAt) return new NextResponse("Not found", { status: 404 });

  const range = parseRange(req.headers.get("range"), Number(asset.sizeBytes));
  if (range === "invalid") {
    return new NextResponse("Range not satisfiable", { status: 416, headers: { "Content-Range": `bytes */${asset.sizeBytes}` } });
  }
  try {
    const file = await driver.stream(key, range);
    const headers: Record<string, string> = {
      "Content-Type": asset.contentType,
      "Content-Length": String(file.length),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
    };
    if (dl) headers["Content-Disposition"] = `attachment; filename="${dl.replace(/["\r\n]/g, "")}"`;
    if (range) {
      headers["Content-Range"] = `bytes ${file.start}-${file.end}/${file.size}`;
      return new NextResponse(file.body, { status: 206, headers });
    }
    return new NextResponse(file.body, { headers });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
