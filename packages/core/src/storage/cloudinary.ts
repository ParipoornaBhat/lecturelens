import { createHash } from "node:crypto";

/**
 * Cloudinary object storage for LectureLens files (audio, slides, board snapshots, photos, PDFs).
 *
 * - Every file is stored as a PRIVATE "raw" asset: never publicly reachable, no image/video
 *   transformations (so no transformation credits and no megapixel limits).
 * - Cloudinary caps each raw upload (10 MB on the free plan). Larger files are split into parts of
 *   at most `maxPartBytes`, and a small JSON manifest records the parts with their sizes and hashes.
 *   The manifest is uploaded last, so a file only "exists" once all of its parts are stored.
 * - Reads download the parts back in order, verify every part's size and SHA-256, and support byte
 *   ranges (audio seeking) by fetching only the parts that overlap the range.
 * - Uploads, downloads and deletes retry on network errors, 429 and 5xx with exponential backoff.
 *
 * Only `fetch` and `node:crypto` are used, so this runs in Node and on Cloudflare Workers (nodejs_compat).
 */

export type CloudinaryConfig = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  /** Folder (public_id prefix) that keeps this app's files together. */
  folder: string;
  /** Largest single part uploaded to Cloudinary. Must stay below the plan's raw upload limit. */
  maxPartBytes: number;
  /** Refuse files larger than this outright. */
  maxObjectBytes: number;
  /** Parallel part transfers per file. */
  concurrency?: number;
  /** Attempts per request (1 = no retries). */
  attempts?: number;
  fetchImpl?: typeof fetch;
  /** Backoff base in ms (tests use 0). */
  backoffMs?: number;
};

export type ManifestPart = { id: string; size: number; sha256: string };
export type Manifest = { v: 1; size: number; contentType: string; partBytes: number; sha256: string; parts: ManifestPart[] };
export type ByteRange = { start: number; end: number };

export class CloudinaryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "CloudinaryError";
  }
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** Cloudinary API request signature: sorted params joined with "&", then the API secret, SHA-1 hex. */
export function signParams(params: Record<string, string | number | undefined>, apiSecret: string) {
  const excluded = new Set(["file", "api_key", "resource_type", "cloud_name"]);
  const toSign = Object.keys(params)
    .filter((k) => !excluded.has(k) && params[k] !== undefined && params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1").update(toSign + apiSecret).digest("hex");
}

/**
 * Map a storage key to a Cloudinary-safe public_id base. Unsafe characters are replaced, and a short
 * hash of the original key is appended so two different keys can never collide after cleaning.
 */
export function publicIdBase(folder: string, key: string) {
  if (!key || key.length > 512) throw new CloudinaryError("Invalid storage key");
  const cleaned = key
    .replace(/\\/g, "/")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .map((seg) => seg.replace(/[^A-Za-z0-9_.-]/g, "_"))
    .join("/");
  if (!cleaned) throw new CloudinaryError("Invalid storage key");
  const tag = createHash("sha256").update(key).digest("hex").slice(0, 10);
  const prefix = folder.replace(/^\/+|\/+$/g, "");
  return `${prefix ? `${prefix}/` : ""}${cleaned}-${tag}`;
}

/** Split a body into parts of at most `partBytes`. An empty body has no parts. */
export function splitIntoParts(body: Uint8Array, partBytes: number): Uint8Array[] {
  if (!Number.isInteger(partBytes) || partBytes <= 0) throw new CloudinaryError("maxPartBytes must be a positive integer");
  const parts: Uint8Array[] = [];
  for (let offset = 0; offset < body.byteLength; offset += partBytes) {
    parts.push(body.subarray(offset, Math.min(offset + partBytes, body.byteLength)));
  }
  return parts;
}

/** Parse an HTTP Range header against a known size. Returns null for "whole file", "invalid" when unsatisfiable. */
export function parseRange(header: string | null | undefined, size: number): ByteRange | null | "invalid" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalid";
  if (size === 0) return "invalid";
  let start: number;
  let end: number;
  if (m[1] === "") {
    // Suffix range: the last N bytes.
    const n = Number(m[2]);
    if (n <= 0) return "invalid";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return "invalid";
  return { start, end };
}

/** Run `fn` over items with at most `limit` running at once, preserving result order. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

export class CloudinaryStorage {
  readonly name = "cloudinary";
  private manifests = new Map<string, Manifest>();
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly cfg: CloudinaryConfig) {
    if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) throw new CloudinaryError("Cloudinary credentials are not configured");
    if (cfg.maxPartBytes <= 0 || cfg.maxObjectBytes <= 0) throw new CloudinaryError("Cloudinary size limits must be positive");
    this.fetchImpl = cfg.fetchImpl ?? fetch;
  }

  private api(path: string) {
    return `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cfg.cloudName)}/raw/${path}`;
  }

  private signed(params: Record<string, string | number | undefined>) {
    const timestamp = Math.floor(Date.now() / 1000);
    const all = { ...params, timestamp };
    return { ...all, api_key: this.cfg.apiKey, signature: signParams(all, this.cfg.apiSecret) };
  }

  /** fetch with retries on network errors, 429 and 5xx. `make` builds a fresh request each attempt. */
  private async request(make: () => [string, RequestInit], what: string): Promise<Response> {
    const attempts = Math.max(1, this.cfg.attempts ?? 4);
    const base = this.cfg.backoffMs ?? 500;
    let lastError: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        const [url, init] = make();
        const res = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(120_000) });
        if (res.status !== 429 && res.status < 500) return res;
        lastError = new CloudinaryError(`${what}: HTTP ${res.status}`, res.status);
        const retryAfter = Number(res.headers.get("retry-after"));
        if (i < attempts - 1) await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(base, i));
      } catch (err) {
        lastError = err;
        if (i < attempts - 1) await sleep(backoff(base, i));
      }
    }
    throw lastError instanceof Error ? lastError : new CloudinaryError(`${what} failed`);
  }

  private async uploadRaw(publicId: string, bytes: Uint8Array, contentType: string) {
    const res = await this.request(() => {
      const form = new FormData();
      const params = this.signed({ public_id: publicId, type: "private", overwrite: "true", invalidate: "true" });
      for (const [k, v] of Object.entries(params)) form.append(k, String(v));
      form.append("file", new Blob([bytes as BlobPart], { type: contentType }), "part");
      return [this.api("upload"), { method: "POST", body: form }];
    }, `upload ${publicId}`);
    const json = (await res.json().catch(() => null)) as { bytes?: number; error?: { message?: string } } | null;
    if (!res.ok || !json) throw new CloudinaryError(`Cloudinary upload failed: ${json?.error?.message ?? `HTTP ${res.status}`}`, res.status);
    if (typeof json.bytes === "number" && json.bytes !== bytes.byteLength) {
      throw new CloudinaryError(`Cloudinary stored ${json.bytes} bytes for ${publicId}, expected ${bytes.byteLength}`);
    }
  }

  private async downloadRaw(publicId: string): Promise<Uint8Array | null> {
    const res = await this.request(() => {
      const params = this.signed({ public_id: publicId, type: "private", expires_at: Math.floor(Date.now() / 1000) + 600 });
      const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
      return [`${this.api("download")}?${qs.toString()}`, { method: "GET" }];
    }, `download ${publicId}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new CloudinaryError(`Cloudinary download failed: HTTP ${res.status}`, res.status);
    return new Uint8Array(await res.arrayBuffer());
  }

  private async destroyRaw(publicId: string) {
    const res = await this.request(() => {
      const form = new FormData();
      const params = this.signed({ public_id: publicId, type: "private", invalidate: "true" });
      for (const [k, v] of Object.entries(params)) form.append(k, String(v));
      return [this.api("destroy"), { method: "POST", body: form }];
    }, `delete ${publicId}`);
    const json = (await res.json().catch(() => null)) as { result?: string } | null;
    // "not found" means it is already gone: deleting is idempotent.
    if (!res.ok && res.status !== 404) throw new CloudinaryError(`Cloudinary delete failed: HTTP ${res.status}`, res.status);
    return json?.result ?? (res.ok ? "ok" : "not found");
  }

  private manifestId(key: string) {
    return `${publicIdBase(this.cfg.folder, key)}/manifest.json`;
  }

  async put(key: string, body: Buffer | Uint8Array, contentType: string) {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
    if (bytes.byteLength > this.cfg.maxObjectBytes) {
      throw new CloudinaryError(
        `File is ${(bytes.byteLength / 1048576).toFixed(1)} MB; the storage limit is ${(this.cfg.maxObjectBytes / 1048576).toFixed(0)} MB.`,
        413,
      );
    }
    const base = publicIdBase(this.cfg.folder, key);
    const chunks = splitIntoParts(bytes, this.cfg.maxPartBytes);
    const parts: ManifestPart[] = chunks.map((c, i) => ({ id: `${base}/p${String(i).padStart(5, "0")}`, size: c.byteLength, sha256: sha256(c) }));

    const uploaded: string[] = [];
    try {
      await pool(chunks, this.cfg.concurrency ?? 3, async (chunk, i) => {
        await this.uploadRaw(parts[i].id, chunk, "application/octet-stream");
        uploaded.push(parts[i].id);
      });
      const manifest: Manifest = { v: 1, size: bytes.byteLength, contentType, partBytes: this.cfg.maxPartBytes, sha256: sha256(bytes), parts };
      // The manifest goes last: until it exists, readers treat the file as missing, never as partial.
      await this.uploadRaw(`${base}/manifest.json`, new TextEncoder().encode(JSON.stringify(manifest)), "application/json");
      this.manifests.set(key, manifest);
    } catch (err) {
      // Best-effort cleanup so a failed upload doesn't leave orphaned parts behind.
      await Promise.allSettled(uploaded.map((id) => this.destroyRaw(id)));
      throw err;
    }
  }

  async manifest(key: string): Promise<Manifest | null> {
    const cached = this.manifests.get(key);
    if (cached) return cached;
    const raw = await this.downloadRaw(this.manifestId(key));
    if (!raw) return null;
    let parsed: Manifest;
    try {
      parsed = JSON.parse(new TextDecoder().decode(raw)) as Manifest;
    } catch {
      throw new CloudinaryError(`Corrupt manifest for ${key}`);
    }
    const total = parsed.parts?.reduce((n, p) => n + p.size, 0);
    if (parsed.v !== 1 || !Array.isArray(parsed.parts) || total !== parsed.size) throw new CloudinaryError(`Corrupt manifest for ${key}`);
    if (this.manifests.size > 500) this.manifests.delete(this.manifests.keys().next().value!);
    this.manifests.set(key, parsed); // keys are write-once, so manifests never change
    return parsed;
  }

  private async fetchPart(part: ManifestPart) {
    const data = await this.downloadRaw(part.id);
    if (!data) throw new CloudinaryError(`Missing part ${part.id}`, 404);
    if (data.byteLength !== part.size || sha256(data) !== part.sha256) throw new CloudinaryError(`Part ${part.id} failed its integrity check`);
    return data;
  }

  async getBuffer(key: string): Promise<Buffer> {
    const m = await this.manifest(key);
    if (!m) throw new CloudinaryError(`File not found: ${key}`, 404);
    const chunks = await pool(m.parts, this.cfg.concurrency ?? 3, (p) => this.fetchPart(p));
    const out = Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
    if (out.byteLength !== m.size || sha256(out) !== m.sha256) throw new CloudinaryError(`File ${key} failed its integrity check`);
    return out;
  }

  /** Stream a file, or the byte range of it, part by part. Only parts overlapping the range are fetched. */
  async stream(key: string, range?: ByteRange | null) {
    const m = await this.manifest(key);
    if (!m) throw new CloudinaryError(`File not found: ${key}`, 404);
    const start = range?.start ?? 0;
    const end = range?.end ?? m.size - 1;
    const wanted: { part: ManifestPart; from: number; to: number }[] = [];
    let offset = 0;
    for (const part of m.parts) {
      const pStart = offset;
      const pEnd = offset + part.size - 1;
      offset += part.size;
      if (pEnd < start || pStart > end) continue;
      wanted.push({ part, from: Math.max(start, pStart) - pStart, to: Math.min(end, pEnd) - pStart + 1 });
    }
    let i = 0;
    const fetchPart = (part: ManifestPart) => this.fetchPart(part);
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (i >= wanted.length) return controller.close();
        const w = wanted[i++];
        try {
          const data = await fetchPart(w.part);
          controller.enqueue(data.subarray(w.from, w.to));
        } catch (err) {
          controller.error(err);
        }
      },
    });
    return { size: m.size, start, end, length: m.size === 0 ? 0 : end - start + 1, body };
  }

  async delete(key: string) {
    const m = await this.manifest(key).catch(() => null);
    this.manifests.delete(key);
    if (!m) return; // already gone
    // Delete the manifest first so the file disappears atomically for readers, then its parts.
    await this.destroyRaw(this.manifestId(key));
    await pool(m.parts, this.cfg.concurrency ?? 3, (p) => this.destroyRaw(p.id));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backoff = (base: number, attempt: number) => (base === 0 ? 0 : base * 2 ** attempt + Math.floor(Math.random() * base));
