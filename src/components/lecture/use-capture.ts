"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, ApiError, newId } from "@/lib/client/api";
import { AudioCapture, audioCaptureSupport, listMicrophones } from "@/lib/client/audio-capture";
import { BrowserSpeech, browserSpeechAvailable } from "@/lib/client/browser-speech";
import { Outbox } from "@/lib/client/outbox";
import { SessionClock } from "@/lib/client/session-clock";
import type { BoardOp } from "./whiteboard/types";

export type LectureState = {
  status: string;
  sessionMs: number;
  serverTime: string;
  startedAt: string | null;
  endedAt: string | null;
  consentConfirmedAt: string | null;
  maxSessionMs: number;
};

export type ChunkUploadState = { seq: number; startMs: number; endMs: number; state: "pending" | "uploading" | "uploaded" | "error"; error?: string; attempts: number };
export type MicState = "idle" | "requesting" | "recording" | "denied" | "unsupported" | "error" | "interrupted";

type StoredChunk = { lectureId: string; seq: number; startMs: number; endMs: number; mimeType: string; blob: Blob; attempts: number };
type StoredOps = { lectureId: string; ops: BoardOp[] };
type StoredSnapshot = { lectureId: string; pageId: string; atMs: number; elementCount: number; reason: string; blob: Blob };

const audioBox = new Outbox<StoredChunk>("audio");
const opsBox = new Outbox<StoredOps>("board-ops");
const snapBox = new Outbox<StoredSnapshot>("snapshots");

/**
 * Orchestrates live capture for one lecture: session clock, state transitions, chunked audio
 * with durable local buffering + retry, browser speech fallback, batched board sync.
 */
const SPEECH_LANG: Record<string, string> = { en: "en-IN", kn: "kn-IN", "kn-en": "en-IN", hi: "hi-IN" };

export function useCapture(lectureId: string, initial: LectureState, opts: { canCapture: boolean; language?: string }) {
  const clock = useMemo(() => {
    const c = new SessionClock();
    c.sync(initial.sessionMs, initial.status);
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [state, setState] = useState<LectureState>(initial);
  const [online, setOnline] = useState(true);
  const [mic, setMic] = useState<MicState>("idle");
  const [micError, setMicError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | undefined>(undefined);
  const [chunks, setChunks] = useState<Map<number, ChunkUploadState>>(new Map());
  const [boardSync, setBoardSync] = useState<{ pending: number; lastSyncedAt: number | null; error: string | null }>({ pending: 0, lastSyncedAt: null, error: null });
  const [fallbackOn, setFallbackOn] = useState(false);
  const [interim, setInterim] = useState("");
  const [busy, setBusy] = useState(false);

  const capture = useRef<AudioCapture | null>(null);
  const speech = useRef<BrowserSpeech | null>(null);
  const seqRef = useRef(0);
  const pendingOps = useRef<BoardOp[]>([]);
  const uploading = useRef(false);
  const flushingOps = useRef(false);

  const now = useCallback(() => clock.now(), [clock]);
  // Re-anchor only when the server state changes.
  useEffect(() => {
    clock.sync(state.sessionMs, state.status);
  }, [clock, state.sessionMs, state.status]);

  /* ------------------------------ network status ------------------------------ */
  useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => { setOnline(true); void drainAudio(); void flushOps(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------- audio upload ------------------------------- */

  const setChunk = (seq: number, patch: Partial<ChunkUploadState> & Pick<ChunkUploadState, "startMs" | "endMs">) =>
    setChunks((m) => {
      const next = new Map(m);
      next.set(seq, { seq, state: "pending", attempts: 0, ...m.get(seq), ...patch });
      return next;
    });

  const drainAudio = useCallback(async () => {
    if (uploading.current) return;
    uploading.current = true;
    try {
      const items = await audioBox.list(`${lectureId}:`);
      for (const [key, c] of items) {
        setChunk(c.seq, { startMs: c.startMs, endMs: c.endMs, state: "uploading", attempts: c.attempts });
        const form = new FormData();
        form.set("file", c.blob, `chunk-${c.seq}`);
        form.set("seq", String(c.seq));
        form.set("startMs", String(c.startMs));
        form.set("endMs", String(c.endMs));
        form.set("mimeType", c.mimeType);
        try {
          await api(`/api/lectures/${lectureId}/audio`, { method: "POST", body: form });
          await audioBox.remove(key);
          setChunk(c.seq, { startMs: c.startMs, endMs: c.endMs, state: "uploaded" });
        } catch (err) {
          const e = err as ApiError;
          const attempts = c.attempts + 1;
          if (!e.retryable && e.status !== 0) {
            // Permanent rejection (validation/size) – keep locally but stop retrying automatically.
            await audioBox.put(key, { ...c, attempts: 99 });
            setChunk(c.seq, { startMs: c.startMs, endMs: c.endMs, state: "error", error: e.message, attempts });
            continue;
          }
          await audioBox.put(key, { ...c, attempts });
          setChunk(c.seq, { startMs: c.startMs, endMs: c.endMs, state: "error", error: e.message, attempts });
          break; // network/server trouble: stop and retry the queue later, in order
        }
      }
    } finally {
      uploading.current = false;
    }
  }, [lectureId]);

  // Restore unsent chunks from a previous page load, then retry periodically.
  useEffect(() => {
    void (async () => {
      const items = await audioBox.list(`${lectureId}:`);
      for (const [, c] of items) {
        setChunk(c.seq, { startMs: c.startMs, endMs: c.endMs, state: "pending", attempts: c.attempts });
        seqRef.current = Math.max(seqRef.current, c.seq + 1);
      }
      if (items.length) toast.info(`Recovered ${items.length} unsent audio chunk${items.length === 1 ? "" : "s"} – uploading now.`);
      void drainAudio();
    })();
    const t = setInterval(() => void drainAudio(), 8000);
    return () => clearInterval(t);
  }, [drainAudio, lectureId]);

  // Sequence numbers must continue after a refresh: seed from what the server already has.
  useEffect(() => {
    api<{ chunks: { seq: number; startMs: number; endMs: number; status: string }[] }>(`/api/lectures/${lectureId}/transcript`)
      .then((t) => {
        seqRef.current = Math.max(seqRef.current, ...t.chunks.map((c) => c.seq + 1), 0);
        setChunks((m) => {
          const next = new Map(m);
          for (const c of t.chunks) if (!next.has(c.seq)) next.set(c.seq, { seq: c.seq, startMs: c.startMs, endMs: c.endMs, state: "uploaded", attempts: 0 });
          return next;
        });
      })
      .catch(() => {});
  }, [lectureId]);

  const startMic = useCallback(async () => {
    const support = audioCaptureSupport();
    if (!support.supported) {
      setMic("unsupported");
      setMicError(support.secureContext ? "This browser can't record audio." : "Audio capture needs HTTPS (or localhost).");
      return false;
    }
    setMic("requesting");
    setMicError(null);
    const cap = new AudioCapture({
      chunkMs: 15_000,
      nextSeq: () => seqRef.current++,
      clock: now,
      onChunk: async (c) => {
        const key = `${lectureId}:${String(c.seq).padStart(6, "0")}`;
        await audioBox.put(key, { lectureId, seq: c.seq, startMs: c.startMs, endMs: c.endMs, mimeType: c.mimeType, blob: c.blob, attempts: 0 });
        setChunk(c.seq, { startMs: c.startMs, endMs: c.endMs, state: "pending" });
        void drainAudio();
      },
      onError: (err) => {
        setMic("error");
        setMicError(err.message);
      },
      onTrackEnded: () => {
        setMic("interrupted");
        setMicError("The microphone was disconnected.");
        toast.error("Microphone disconnected – audio capture stopped. Reconnect and resume.");
      },
    });
    try {
      await cap.start(deviceId);
      capture.current = cap;
      setMic("recording");
      setDevices(await listMicrophones());
      return true;
    } catch (err) {
      const name = (err as DOMException).name;
      setMic(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "error");
      setMicError(
        name === "NotAllowedError"
          ? "Microphone permission was denied. Allow it in the browser's site settings to record audio."
          : name === "NotFoundError"
            ? "No microphone was found."
            : (err as Error).message,
      );
      return false;
    }
  }, [deviceId, drainAudio, lectureId, now]);

  const stopMic = useCallback(async () => {
    const cap = capture.current;
    capture.current = null;
    if (cap) await cap.stop();
    if (mic === "recording") setMic("idle");
  }, [mic]);

  const switchDevice = useCallback(async (id: string) => {
    setDeviceId(id);
    if (capture.current) {
      await capture.current.stop();
      capture.current = null;
      setTimeout(() => void startMic(), 0);
    }
  }, [startMic]);

  /* --------------------------- browser speech fallback --------------------------- */

  const startFallback = useCallback(() => {
    if (!browserSpeechAvailable()) {
      toast.error("This browser doesn't offer speech recognition. Use Chrome or Edge, or configure a speech-to-text provider.");
      return;
    }
    const pending: { clientId: string; startMs: number; endMs: number; text: string; confidence: number | null }[] = [];
    let timer: ReturnType<typeof setTimeout> | null = null;
    const send = async () => {
      timer = null;
      const batch = pending.splice(0, pending.length);
      if (!batch.length) return;
      try {
        await api(`/api/lectures/${lectureId}/transcript/browser`, { method: "POST", json: { segments: batch } });
      } catch {
        pending.unshift(...batch);
        timer = setTimeout(send, 5000);
      }
    };
    const s = new BrowserSpeech({
      lang: SPEECH_LANG[opts.language ?? "en"] ?? "en-IN",
      clock: now,
      onFinal: (seg) => {
        pending.push({ clientId: newId(), ...seg });
        if (!timer) timer = setTimeout(send, 800);
      },
      onInterim: setInterim,
      onError: (m) => toast.warning(m),
    });
    s.start();
    speech.current = s;
    setFallbackOn(true);
  }, [lectureId, now, opts.language]);

  const stopFallback = useCallback(() => {
    speech.current?.stop();
    speech.current = null;
    setFallbackOn(false);
    setInterim("");
  }, []);

  /* -------------------------------- transitions -------------------------------- */

  const transition = useCallback(
    async (action: "start" | "pause" | "resume" | "end", extra: { consentConfirmed?: boolean } = {}) => {
      setBusy(true);
      try {
        if (action === "pause" || action === "end") {
          await stopMic();
          if (speech.current) speech.current.stop();
        }
        const next = await api<LectureState>(`/api/lectures/${lectureId}/state`, {
          method: "POST",
          json: { action, clientEventId: newId(), ...extra },
        });
        setState(next);
        clock.sync(next.sessionMs, next.status);
        if (action === "start" || action === "resume") {
          await startMic();
          if (fallbackOn && speech.current) speech.current.start();
        }
        if (action === "end") {
          stopFallback();
          await flushOps();
          await drainAudio();
        }
        return next;
      } catch (err) {
        toast.error((err as Error).message);
        throw err;
      } finally {
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clock, drainAudio, fallbackOn, lectureId, startMic, stopFallback, stopMic],
  );

  /* --------------------------------- board sync --------------------------------- */

  const flushOps = useCallback(async () => {
    if (flushingOps.current) return;
    flushingOps.current = true;
    try {
      // Move in-memory ops into the durable outbox first, then send everything in order.
      if (pendingOps.current.length) {
        const batch = pendingOps.current.splice(0, pendingOps.current.length);
        await opsBox.put(`${lectureId}:${Date.now().toString().padStart(15, "0")}:${newId()}`, { lectureId, ops: batch });
      }
      const items = await opsBox.list(`${lectureId}:`);
      setBoardSync((s) => ({ ...s, pending: items.reduce((a, [, v]) => a + v.ops.length, 0) }));
      for (const [key, item] of items) {
        // Split huge batches to respect the server limit.
        for (let i = 0; i < item.ops.length; i += 300) {
          await api(`/api/lectures/${lectureId}/board`, { method: "POST", json: { ops: item.ops.slice(i, i + 300) } });
        }
        await opsBox.remove(key);
      }
      setBoardSync({ pending: 0, lastSyncedAt: Date.now(), error: null });
    } catch (err) {
      const e = err as ApiError;
      setBoardSync((s) => ({ ...s, error: e.message }));
      if (!e.retryable && e.status !== 0) {
        // Drop permanently-rejected batches so they don't block later edits; surface the error.
        const items = await opsBox.list(`${lectureId}:`);
        if (items[0]) await opsBox.remove(items[0][0]);
        toast.error(`A board change couldn't be saved: ${e.message}`);
      }
    } finally {
      flushingOps.current = false;
    }
  }, [lectureId]);

  const queueOps = useCallback((ops: BoardOp[]) => {
    if (!opts.canCapture) return;
    // Coalesce: keep only the latest upsert per element within the in-memory batch.
    for (const op of ops) {
      const key = op.op === "stroke.upsert" ? op.stroke.id : op.op === "object.upsert" ? op.object.id : null;
      if (key) {
        const i = pendingOps.current.findIndex((p) => (p.op === "stroke.upsert" && p.stroke.id === key) || (p.op === "object.upsert" && p.object.id === key));
        if (i >= 0) pendingOps.current.splice(i, 1);
      }
      pendingOps.current.push(op);
    }
    setBoardSync((s) => ({ ...s, pending: s.pending + ops.length }));
  }, [opts.canCapture]);

  useEffect(() => {
    if (!opts.canCapture) return;
    const t = setInterval(() => void flushOps(), 1500);
    void flushOps();
    return () => clearInterval(t);
  }, [flushOps, opts.canCapture]);

  const uploadSnapshot = useCallback(async (pageId: string, blob: Blob, elementCount: number, reason: string) => {
    const key = `${lectureId}:${Date.now()}:${pageId}`;
    await snapBox.put(key, { lectureId, pageId, atMs: now(), elementCount, reason, blob });
    for (const [k, s] of await snapBox.list(`${lectureId}:`)) {
      const form = new FormData();
      form.set("file", s.blob, "page.png");
      form.set("pageId", s.pageId);
      form.set("atMs", String(s.atMs));
      form.set("width", "1600");
      form.set("height", "900");
      form.set("elementCount", String(s.elementCount));
      form.set("reason", s.reason);
      try {
        await api(`/api/lectures/${lectureId}/board/snapshots`, { method: "POST", body: form });
        await snapBox.remove(k);
      } catch (err) {
        if (!(err as ApiError).retryable) await snapBox.remove(k);
        break;
      }
    }
  }, [lectureId, now]);

  /* ------------------------------- page lifecycle ------------------------------- */

  const live = state.status === "live" || state.status === "paused";
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (live || pendingOps.current.length || chunksPending(chunks)) {
        void flushOps();
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [chunks, flushOps, live]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushOps();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [flushOps]);

  // If we reload into a live lecture, the mic is not running until the user reconnects it.
  useEffect(() => {
    if (initial.status === "live" && opts.canCapture) setMic("interrupted");
    void listMicrophones().then(setDevices).catch(() => {});
  }, [initial.status, opts.canCapture]);

  useEffect(() => () => { void capture.current?.stop(); speech.current?.stop(); }, []);

  return {
    state,
    setState,
    clock: now,
    online,
    mic,
    micError,
    devices,
    deviceId,
    switchDevice,
    startMic,
    chunks,
    retryUploads: drainAudio,
    boardSync,
    queueOps,
    flushOps,
    uploadSnapshot,
    transition,
    busy,
    fallbackOn,
    startFallback,
    stopFallback,
    interim,
    level: () => capture.current?.level() ?? 0,
  };
}

function chunksPending(m: Map<number, ChunkUploadState>) {
  for (const c of m.values()) if (c.state !== "uploaded") return true;
  return false;
}

export type Capture = ReturnType<typeof useCapture>;
