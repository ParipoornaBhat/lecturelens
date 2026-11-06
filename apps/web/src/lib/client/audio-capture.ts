"use client";

export type CapturedChunk = { seq: number; startMs: number; endMs: number; blob: Blob; mimeType: string };

const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

export function supportedAudioMime(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return PREFERRED_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
}

export function audioCaptureSupport() {
  const hasMedia = typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const mime = supportedAudioMime();
  return { supported: hasMedia && mime !== null, mime, secureContext: typeof window !== "undefined" && window.isSecureContext };
}

/**
 * Microphone capture split into self-contained chunks. The recorder is restarted every
 * `chunkMs` so every chunk is an independently decodable file – a lost or late chunk never
 * corrupts the others, and each can be transcribed on its own.
 */
export class AudioCapture {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private rotateTimer: ReturnType<typeof setTimeout> | null = null;
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  private chunkStartMs = 0;
  private parts: Blob[] = [];
  private active = false;

  constructor(
    private opts: {
      chunkMs?: number;
      nextSeq: () => number;
      clock: () => number;
      onChunk: (c: CapturedChunk) => void;
      onError: (err: Error) => void;
      onTrackEnded?: () => void;
    },
  ) {}

  get isActive() {
    return this.active;
  }

  async start(deviceId?: string) {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    for (const t of this.stream.getAudioTracks()) t.addEventListener("ended", () => this.opts.onTrackEnded?.());
    try {
      this.audioCtx = new AudioContext();
      const src = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      src.connect(this.analyser);
    } catch {
      /* level meter is optional */
    }
    this.active = true;
    this.beginSegment();
  }

  /** Current input level 0..1 for the meter. */
  level(): number {
    if (!this.analyser) return 0;
    const data = new Uint8Array(this.analyser.fftSize);
    this.analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / data.length) * 3);
  }

  private beginSegment() {
    if (!this.stream || !this.active) return;
    const mime = supportedAudioMime() || undefined;
    const rec = new MediaRecorder(this.stream, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : undefined);
    this.recorder = rec;
    this.parts = [];
    this.chunkStartMs = this.opts.clock();
    const startMs = this.chunkStartMs;
    rec.ondataavailable = (e) => e.data.size && this.parts.push(e.data);
    rec.onerror = (e) => this.opts.onError(new Error((e as unknown as { error?: Error }).error?.message ?? "Recorder error"));
    rec.onstop = () => {
      const endMs = this.opts.clock();
      if (this.parts.length) {
        const blob = new Blob(this.parts, { type: rec.mimeType || mime || "audio/webm" });
        if (blob.size > 0 && endMs > startMs) {
          this.opts.onChunk({ seq: this.opts.nextSeq(), startMs, endMs, blob, mimeType: blob.type });
        }
      }
      if (this.active) this.beginSegment();
    };
    rec.start(1000);
    this.rotateTimer = setTimeout(() => rec.state !== "inactive" && rec.stop(), this.opts.chunkMs ?? 15_000);
  }

  /** Flush the current chunk and stop (pause or end). Resolves after the final chunk is emitted. */
  async stop(): Promise<void> {
    this.active = false;
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    const rec = this.recorder;
    if (rec && rec.state !== "inactive") {
      await new Promise<void>((resolve) => {
        const prev = rec.onstop;
        rec.onstop = (ev) => {
          prev?.call(rec, ev);
          resolve();
        };
        rec.stop();
      });
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    await this.audioCtx?.close().catch(() => {});
    this.audioCtx = null;
    this.analyser = null;
  }
}

export async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
}
