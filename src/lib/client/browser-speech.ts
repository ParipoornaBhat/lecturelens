"use client";

/**
 * Browser speech-recognition FALLBACK (Web Speech API). Availability and accuracy vary by
 * browser (Chrome/Edge send audio to the vendor's service; Firefox has none). Segments created
 * this way are labelled "browser fallback" and never replace provider transcription.
 */

type SR = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export function browserSpeechAvailable() {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export class BrowserSpeech {
  private rec: SR | null = null;
  private wanted = false;
  private segmentStart: number | null = null;

  constructor(
    private opts: {
      lang?: string;
      clock: () => number;
      onFinal: (seg: { startMs: number; endMs: number; text: string; confidence: number | null }) => void;
      onInterim?: (text: string) => void;
      onError?: (message: string) => void;
    },
  ) {}

  start() {
    const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) throw new Error("Speech recognition is not available in this browser.");
    this.wanted = true;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = this.opts.lang ?? navigator.language ?? "en-US";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alt = r[0];
        if (this.segmentStart === null) this.segmentStart = this.opts.clock();
        if (r.isFinal) {
          const text = alt.transcript.trim();
          if (text) this.opts.onFinal({ startMs: this.segmentStart, endMs: this.opts.clock(), text, confidence: alt.confidence || null });
          this.segmentStart = null;
          this.opts.onInterim?.("");
        } else {
          this.opts.onInterim?.(alt.transcript);
        }
      }
    };
    rec.onerror = (e) => {
      if (e.error !== "no-speech" && e.error !== "aborted") this.opts.onError?.(`Browser speech recognition: ${e.error}`);
    };
    // Engines stop after silence; restart while wanted.
    rec.onend = () => {
      if (this.wanted) setTimeout(() => this.wanted && rec.start(), 250);
    };
    rec.start();
    this.rec = rec;
  }

  stop() {
    this.wanted = false;
    this.rec?.stop();
    this.rec = null;
    this.segmentStart = null;
  }
}
