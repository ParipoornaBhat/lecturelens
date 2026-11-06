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
import { env } from "@/lib/env";

/** Provider-agnostic object storage. Keys are opaque, unguessable paths – never user input. */
export interface StorageDriver {
  readonly name: string;
  put(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void>;
  getBuffer(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
  /** Short-lived URL a browser can fetch directly. Only issue after an authorization check. */
  signedUrl(key: string, opts: { expiresInSec: number; downloadName?: string; contentType?: string }): Promise<string>;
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

class LocalStorage implements StorageDriver {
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
    const expires = Math.floor(Date.now() / 1000) + opts.expiresInSec;
    const dl = opts.downloadName ?? "";
    const qs = new URLSearchParams({ k: key, e: String(expires), s: sign(`${key}\n${expires}\n${dl}`) });
    if (dl) qs.set("dl", dl);
    return `/api/files?${qs.toString()}`;
  }
  async stream(key: string) {
    const full = this.resolve(key);
    const info = await stat(full);
    return { size: info.size, body: Readable.toWeb(createReadStream(full)) as ReadableStream };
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

let driver: StorageDriver | undefined;
export function storage(): StorageDriver {
  driver ??= env().STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage();
  return driver;
}

export function localStorageDriver(): LocalStorage | null {
  const s = storage();
  return s instanceof LocalStorage ? s : null;
}
