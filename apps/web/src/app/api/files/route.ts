import { NextResponse, type NextRequest, connection } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { fileAssets } from "@/db/schema";
import { localStorageDriver, verifyLocalSignature } from "@/lib/storage";

/** Serves local-disk files for signed, expiring URLs (development storage driver only). */
export async function GET(req: NextRequest) {
  await connection();
  const local = localStorageDriver();
  if (!local) return new NextResponse("Not found", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const key = sp.get("k") ?? "";
  const expires = Number(sp.get("e"));
  const sig = sp.get("s") ?? "";
  const dl = sp.get("dl") ?? undefined;
  if (!key || !verifyLocalSignature(key, expires, sig, dl)) return new NextResponse("Link expired or invalid", { status: 403 });

  const [asset] = await db.select({ contentType: fileAssets.contentType }).from(fileAssets).where(eq(fileAssets.storageKey, key));
  if (!asset) return new NextResponse("Not found", { status: 404 });
  try {
    const { body, size } = await local.stream(key);
    return new NextResponse(body, {
      headers: {
        "Content-Type": asset.contentType,
        "Content-Length": String(size),
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
        ...(dl ? { "Content-Disposition": `attachment; filename="${dl.replace(/"/g, "")}"` } : {}),
      },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
