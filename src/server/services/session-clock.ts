/** Pure helpers for the lecture session clock (shared by server and tests). */

export type ClockState = {
  status: string;
  activeMs: number;
  lastResumedAt: Date | null;
};

/** Active (non-paused) milliseconds of lecture time at `now`. */
export function sessionMsAt(state: ClockState, now: Date = new Date()): number {
  const running = state.lastResumedAt && state.status === "live" ? now.getTime() - state.lastResumedAt.getTime() : 0;
  return state.activeMs + Math.max(0, running);
}

export type Transition = "start" | "pause" | "resume" | "end";

const ALLOWED: Record<Transition, string[]> = {
  start: ["draft"],
  pause: ["live"],
  resume: ["paused"],
  end: ["live", "paused"],
};

export function canTransition(status: string, action: Transition) {
  return ALLOWED[action].includes(status);
}

/** Compute the next clock fields for a transition. Throws on an illegal transition. */
export function applyTransition(state: ClockState, action: Transition, now: Date = new Date()) {
  if (!canTransition(state.status, action)) {
    throw new Error(`Cannot ${action} a lecture that is ${state.status}`);
  }
  const atMs = sessionMsAt(state, now);
  switch (action) {
    case "start":
    case "resume":
      return { status: "live" as const, activeMs: state.activeMs, lastResumedAt: now, atMs };
    case "pause":
      return { status: "paused" as const, activeMs: atMs, lastResumedAt: null, atMs };
    case "end":
      return { status: "ended" as const, activeMs: atMs, lastResumedAt: null, atMs };
  }
}
