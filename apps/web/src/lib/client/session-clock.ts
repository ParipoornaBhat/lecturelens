"use client";

/**
 * Client view of the lecture session clock. The server is authoritative; the client keeps an
 * anchor (server sessionMs at a local monotonic time) and extrapolates while status is live.
 */
export class SessionClock {
  private anchorMs = 0;
  private anchorPerf = 0;
  private running = false;

  sync(sessionMs: number, status: string) {
    this.anchorMs = sessionMs;
    this.anchorPerf = performance.now();
    this.running = status === "live";
  }

  now(): number {
    return Math.round(this.running ? this.anchorMs + (performance.now() - this.anchorPerf) : this.anchorMs);
  }

  get isRunning() {
    return this.running;
  }
}
