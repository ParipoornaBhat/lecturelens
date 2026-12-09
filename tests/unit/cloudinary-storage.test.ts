import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CloudinaryStorage,
  parseRange,
  publicIdBase,
  signParams,
  splitIntoParts,
} from "@lecturelens/core/storage/cloudinary";

const SECRET = "test-secret";

/**
 * In-memory stand-in for Cloudinary's raw upload / download / destroy endpoints.
 * Every request's signature is checked, so the tests also prove requests are signed correctly.
 */
function fakeCloudinary(opts: { failUploadAt?: number; transientFailures?: number; corrupt?: (id: string) => boolean } = {}) {
  const store = new Map<string, Uint8Array>();
  const calls = { upload: 0, download: 0, destroy: 0 };
  let transient = opts.transientFailures ?? 0;

  const verify = (params: Record<string, string>) => {
    const { signature, api_key, ...rest } = params;
    expect(api_key).toBe("key");
    expect(signature).toBe(signParams(rest, SECRET));
  };

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const op = url.pathname.split("/").pop()!;
    if (transient > 0) {
      transient--;
      return new Response("busy", { status: op === "download" ? 503 : 429, headers: { "retry-after": "0" } });
    }
    if (op === "upload") {
      calls.upload++;
      if (opts.failUploadAt && calls.upload === opts.failUploadAt) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 400 });
      const form = init!.body as FormData;
      const params: Record<string, string> = {};
      let file: Blob | undefined;
      for (const [k, v] of form.entries()) {
        if (k === "file") file = v as Blob;
        else params[k] = String(v);
      }
      verify(params);
      expect(params.type).toBe("private");
      const bytes = new Uint8Array(await file!.arrayBuffer());
      store.set(params.public_id, bytes);
      return Response.json({ public_id: params.public_id, bytes: bytes.byteLength });
    }
    if (op === "download") {
      calls.download++;
      const params = Object.fromEntries(url.searchParams.entries());
      verify(params);
      expect(Number(params.expires_at)).toBeGreaterThan(Date.now() / 1000);
      const data = store.get(params.public_id);
      if (!data) return new Response("not found", { status: 404 });
      const out = new Uint8Array(data);
      if (opts.corrupt?.(params.public_id) && out.length) out[0] ^= 0xff;
      return new Response(out);
    }
    if (op === "destroy") {
      calls.destroy++;
      const form = init!.body as FormData;
      const params = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
      verify(params);
      const existed = store.delete(params.public_id);
      return Response.json({ result: existed ? "ok" : "not found" });
    }
    return new Response("unknown", { status: 400 });
  }) as typeof fetch;

  return { store, calls, fetchImpl };
}

function makeStorage(fake: ReturnType<typeof fakeCloudinary>, overrides: Partial<ConstructorParameters<typeof CloudinaryStorage>[0]> = {}) {
  return new CloudinaryStorage({
    cloudName: "demo",
    apiKey: "key",
    apiSecret: SECRET,
    folder: "lecturelens",
    maxPartBytes: 1000,
    maxObjectBytes: 1_000_000,
    backoffMs: 0,
    fetchImpl: fake.fetchImpl,
    ...overrides,
  });
}

async function readAll(stream: ReadableStream<Uint8Array>) {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

describe("Cloudinary request signing", () => {
  it("matches Cloudinary's documented signature example", () => {
    // From Cloudinary's "Generating authentication signatures" docs.
    const sig = signParams({ eager: "w_400,h_300,c_pad|w_260,h_200,c_crop", public_id: "sample_image", timestamp: 1315060510 }, "abcd");
    expect(sig).toBe("bfd09f95f331f558cbd1320e67aa8d488770583e");
  });

  it("ignores file, api_key, resource_type, cloud_name and empty values", () => {
    const a = signParams({ public_id: "x", timestamp: 1 }, "s");
    const b = signParams({ public_id: "x", timestamp: 1, file: "f", api_key: "k", resource_type: "raw", cloud_name: "c", note: "" }, "s");
    expect(a).toBe(b);
  });
});

describe("splitting and keys", () => {
  it("splits into parts no larger than the limit, keeping every byte", () => {
    const body = randomBytes(2500);
    const parts = splitIntoParts(body, 1000);
    expect(parts.map((p) => p.byteLength)).toEqual([1000, 1000, 500]);
    expect(Buffer.concat(parts)).toEqual(body);
    expect(splitIntoParts(randomBytes(2000), 1000).map((p) => p.byteLength)).toEqual([1000, 1000]);
    expect(splitIntoParts(new Uint8Array(0), 1000)).toEqual([]);
    expect(() => splitIntoParts(body, 0)).toThrow();
  });

  it("makes safe, collision-free public ids that stay inside the folder", () => {
    const a = publicIdBase("lecturelens", "lectures/1/audio/a b.webm");
    const b = publicIdBase("lecturelens", "lectures/1/audio/a_b.webm");
    expect(a).toMatch(/^lecturelens\/lectures\/1\/audio\/a_b\.webm-[0-9a-f]{10}$/);
    expect(a).not.toBe(b); // same cleaned name, different keys
    expect(publicIdBase("lecturelens", "../../etc/passwd")).toMatch(/^lecturelens\/etc\/passwd-/);
    expect(() => publicIdBase("lecturelens", "")).toThrow();
    expect(() => publicIdBase("lecturelens", "/../")).toThrow();
  });
});

describe("parseRange", () => {
  it("handles normal, open-ended, suffix and invalid ranges", () => {
    expect(parseRange(null, 100)).toBeNull();
    expect(parseRange("bytes=0-9", 100)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=90-", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
    expect(parseRange("bytes=50-500", 100)).toEqual({ start: 50, end: 99 }); // clamped
    expect(parseRange("bytes=-500", 100)).toEqual({ start: 0, end: 99 });
    expect(parseRange("bytes=100-", 100)).toBe("invalid");
    expect(parseRange("bytes=9-3", 100)).toBe("invalid");
    expect(parseRange("bytes=-", 100)).toBe("invalid");
    expect(parseRange("items=0-1", 100)).toBe("invalid");
    expect(parseRange("bytes=0-1,5-6", 100)).toBe("invalid"); // multipart ranges are not supported
    expect(parseRange("bytes=0-0", 0)).toBe("invalid");
  });
});

describe("CloudinaryStorage", () => {
  it("round-trips a small file as one part plus a manifest", async () => {
    const fake = fakeCloudinary();
    const s = makeStorage(fake);
    const body = randomBytes(300);
    await s.put("lectures/1/audio/x.webm", body, "audio/webm");
    expect(fake.store.size).toBe(2);
    expect(await makeStorage(fake).getBuffer("lectures/1/audio/x.webm")).toEqual(body); // fresh instance: no cache
  });

  it("splits a large file into parts and reassembles it exactly", async () => {
    const fake = fakeCloudinary();
    const s = makeStorage(fake);
    const body = randomBytes(4321);
    await s.put("decks/big.pdf", body, "application/pdf");
    expect(fake.store.size).toBe(5 + 1); // 4 full parts + 1 partial + manifest
    for (const [id, bytes] of fake.store) if (!id.endsWith("manifest.json")) expect(bytes.byteLength).toBeLessThanOrEqual(1000);
    const m = await makeStorage(fake).manifest("decks/big.pdf");
    expect(m).toMatchObject({ v: 1, size: 4321, contentType: "application/pdf" });
    expect(await makeStorage(fake).getBuffer("decks/big.pdf")).toEqual(body);
  });

  it("stores an empty file with no parts", async () => {
    const fake = fakeCloudinary();
    const s = makeStorage(fake);
    await s.put("empty.txt", new Uint8Array(0), "text/plain");
    expect(fake.store.size).toBe(1);
    expect((await makeStorage(fake).getBuffer("empty.txt")).byteLength).toBe(0);
    const st = await makeStorage(fake).stream("empty.txt");
    expect(st.length).toBe(0);
    expect((await readAll(st.body)).byteLength).toBe(0);
  });

  it("streams byte ranges across part boundaries, fetching only the parts it needs", async () => {
    const fake = fakeCloudinary();
    const s = makeStorage(fake);
    const body = randomBytes(4321);
    await s.put("rec.webm", body, "audio/webm");
    const reader = makeStorage(fake);
    await reader.manifest("rec.webm");
    const before = fake.calls.download;
    const r = await reader.stream("rec.webm", { start: 950, end: 2050 });
    expect(r.length).toBe(1101);
    expect(await readAll(r.body)).toEqual(body.subarray(950, 2051));
    expect(fake.calls.download - before).toBe(3); // parts 0, 1 and 2 only
    const tail = await reader.stream("rec.webm", { start: 4320, end: 4320 });
    expect(await readAll(tail.body)).toEqual(body.subarray(4320));
    const whole = await reader.stream("rec.webm");
    expect(await readAll(whole.body)).toEqual(body);
  });

  it("rejects corrupted parts instead of returning bad data", async () => {
    const fake = fakeCloudinary({ corrupt: (id) => id.endsWith("/p00001") });
    const s = makeStorage(fake);
    await s.put("c.bin", randomBytes(2500), "application/octet-stream");
    await expect(makeStorage(fake).getBuffer("c.bin")).rejects.toThrow(/integrity/);
  });

  it("reports missing files and deletes idempotently", async () => {
    const fake = fakeCloudinary();
    const s = makeStorage(fake);
    await expect(s.getBuffer("nope.bin")).rejects.toThrow(/not found/i);
    await expect(s.delete("nope.bin")).resolves.toBeUndefined();
    await s.put("d.bin", randomBytes(2500), "application/octet-stream");
    expect(fake.store.size).toBe(4);
    await s.delete("d.bin");
    expect(fake.store.size).toBe(0);
    await expect(makeStorage(fake).getBuffer("d.bin")).rejects.toThrow(/not found/i);
    await expect(s.delete("d.bin")).resolves.toBeUndefined();
  });

  it("cleans up uploaded parts when an upload fails part-way, and never writes a manifest", async () => {
    const fake = fakeCloudinary({ failUploadAt: 3 });
    const s = makeStorage(fake, { concurrency: 1 });
    await expect(s.put("f.bin", randomBytes(4000), "application/octet-stream")).rejects.toThrow(/boom/);
    expect([...fake.store.keys()].filter((k) => k.endsWith("manifest.json"))).toEqual([]);
    expect(fake.store.size).toBe(0);
    await expect(makeStorage(fake).getBuffer("f.bin")).rejects.toThrow(/not found/i);
  });

  it("retries rate limits and server errors", async () => {
    const fake = fakeCloudinary({ transientFailures: 3 });
    const s = makeStorage(fake);
    const body = randomBytes(1500);
    await s.put("r.bin", body, "application/octet-stream");
    expect(await makeStorage(fake).getBuffer("r.bin")).toEqual(body);
  });

  it("gives up after the last attempt", async () => {
    const fake = fakeCloudinary({ transientFailures: 50 });
    const s = makeStorage(fake, { attempts: 3 });
    await expect(s.put("g.bin", randomBytes(10), "application/octet-stream")).rejects.toThrow(/HTTP 429/);
  });

  it("refuses files over the size limit before uploading anything", async () => {
    const fake = fakeCloudinary();
    const s = makeStorage(fake, { maxObjectBytes: 2000 });
    await expect(s.put("huge.bin", randomBytes(2001), "application/octet-stream")).rejects.toThrow(/storage limit/);
    expect(fake.calls.upload).toBe(0);
  });

  it("refuses to start without credentials", () => {
    const fake = fakeCloudinary();
    expect(() => makeStorage(fake, { apiSecret: "" })).toThrow(/credentials/);
  });
});
