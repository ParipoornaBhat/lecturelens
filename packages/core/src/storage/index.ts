import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../env";
import { CloudinaryStorage, type ByteRange } from "./cloudinary";

export { parseRange, type ByteRange } from "./cloudinary";

/** Provider-agnostic object storage. Keys are opaque, unguessable paths – never user input. */
export interface StorageDriver {
  readonly name: string;
  put(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void>;
  getBuffer(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** Short-lived URL a browser can fetch directly. Only issue after an authorization check. */
  signedUrl(key: string, opts: { expiresInSec: number; downloadName?: string; contentType?: string }): Promise<string>;
}

/** Drivers whose files are served by the app itself through /api/files (local disk, Cloudinary). */
export interface StreamingDriver extends StorageDriver {
  stream(key: string, range?: ByteRange | null): Promise<{ size: number; start: number; end: number; length: number; body: ReadableStream }>;
}

/* --------------------------------- Local --------------------------------- */

function sign(payload: string) {
  return createHmac("sha256", env().AUTH_SECRET).update(payload).digest("base64url");
}

export function verifyLocalSignature(key: string, expires: number, signature: string, dl?: string) {
  if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(`${key}\n${expires}\n${dl ?? ""}`));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** An expiring, HMAC-signed /api/files URL, checked by verifyLocalSignature before anything is served. */
function appSignedUrl(key: string, opts: { expiresInSec: number; downloadName?: string }) {
  const expires = Math.floor(Date.now() / 1000) + opts.expiresInSec;
  const dl = opts.downloadName ?? "";
  const qs = new URLSearchParams({ k: key, e: String(expires), s: sign(`${key}\n${expires}\n${dl}`) });
  if (dl) qs.set("dl", dl);
  return `/api/files?${qs.toString()}`;
}

class LocalStorage implements StreamingDriver {
  readonly name = "local";
  private root = path.resolve(env().LOCAL_STORAGE_DIR);

  resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Invalid storage key");
    return full;
  }
  async put(key: string, body: Buffer | Uint8Array) {
    const full = this.resolve(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, body);
  }
  async getBuffer(key: string) {
    return readFile(this.resolve(key));
  }
  async delete(key: string) {
    await rm(this.resolve(key), { force: true });
  }
  async signedUrl(key: string, opts: { expiresInSec: number; downloadName?: string }) {
    return appSignedUrl(key, opts);
  }
  async stream(key: string, range?: ByteRange | null) {
    const full = this.resolve(key);
    const info = await stat(full);
    const start = range?.start ?? 0;
    const end = range?.end ?? info.size - 1;
    const length = info.size === 0 ? 0 : end - start + 1;
    const body =
      info.size === 0
        ? new ReadableStream({ start: (c) => c.close() })
        : (Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream);
    return { size: info.size, start, end, length, body };
  }
}

/* ----------------------------------- S3 ---------------------------------- */

class S3Storage implements StorageDriver {
  readonly name = "s3";
  private client: S3Client;
  private bucket: string;

  constructor() {
    const e = env();
    this.bucket = e.OBJECT_STORAGE_BUCKET!;
    this.client = new S3Client({
      region: e.OBJECT_STORAGE_REGION,
      endpoint: e.OBJECT_STORAGE_ENDPOINT || undefined,
      forcePathStyle: e.OBJECT_STORAGE_FORCE_PATH_STYLE,
      credentials: { accessKeyId: e.OBJECT_STORAGE_ACCESS_KEY!, secretAccessKey: e.OBJECT_STORAGE_SECRET_KEY! },
    });
  }
  async put(key: string, body: Buffer | Uint8Array, contentType: string) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: "AES256" }),
    );
  }
  async getBuffer(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }
  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
  async signedUrl(key: string, opts: { expiresInSec: number; downloadName?: string; contentType?: string }) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: opts.contentType,
        ResponseContentDisposition: opts.downloadName
          ? `attachment; filename="${opts.downloadName.replace(/"/g, "")}"`
          : undefined,
      }),
      { expiresIn: opts.expiresInSec },
    );
  }
}

/* ------------------------------- Cloudinary ------------------------------ */

class CloudinaryDriver implements StreamingDriver {
  readonly name = "cloudinary";
  private store: CloudinaryStorage;
  constructor() {
    const e = env();
    this.store = new CloudinaryStorage({
      cloudName: e.CLOUDINARY_CLOUD_NAME!,
      apiKey: e.CLOUDINARY_API_KEY!,
      apiSecret: e.CLOUDINARY_API_SECRET!,
      folder: e.CLOUDINARY_FOLDER,
      maxPartBytes: e.CLOUDINARY_MAX_PART_BYTES,
      maxObjectBytes: e.CLOUDINARY_MAX_OBJECT_BYTES,
    });
  }
  put(key: string, body: Buffer | Uint8Array, contentType: string) {
    return this.store.put(key, body, contentType);
  }
  getBuffer(key: string) {
    return this.store.getBuffer(key);
  }
  delete(key: string) {
    return this.store.delete(key);
  }
  // Files may be split into parts, so browsers fetch them through the app rather than from Cloudinary.
  async signedUrl(key: string, opts: { expiresInSec: number; downloadName?: string }) {
    return appSignedUrl(key, opts);
  }
  stream(key: string, range?: ByteRange | null) {
    return this.store.stream(key, range);
  }
}

let driver: StorageDriver | undefined;
export function storage(): StorageDriver {
  if (!driver) {
    const kind = env().STORAGE_DRIVER;
    driver = kind === "s3" ? new S3Storage() : kind === "cloudinary" ? new CloudinaryDriver() : new LocalStorage();
  }
  return driver;
}

/** The active driver when the app serves files itself (local disk or Cloudinary); null for S3 presigned URLs. */
export function streamingDriver(): StreamingDriver | null {
  const s = storage();
  return "stream" in s ? (s as StreamingDriver) : null;
}

/** @deprecated Use streamingDriver(). Kept for older call sites. */
export function localStorageDriver(): StreamingDriver | null {
  const s = storage();
  return s instanceof LocalStorage ? s : null;
}
