import { describe, expect, it } from "vitest";
import { createEmptyCard, fsrs, Rating } from "ts-fsrs";

describe("FSRS Spaced Repetition Scheduling", () => {
  it("schedules card reviews with increasing intervals for higher ratings", () => {
    const f = fsrs();
    const now = new Date("2026-11-07T00:00:00Z");
    const emptyCard = createEmptyCard(now);

    const schedule = f.repeat(emptyCard, now);

    const againCard = schedule[Rating.Again].card;
    const hardCard = schedule[Rating.Hard].card;
    const goodCard = schedule[Rating.Good].card;
    const easyCard = schedule[Rating.Easy].card;

    // Verify all cards produce valid due dates
    expect(againCard.due.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(hardCard.due.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(goodCard.due.getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect(easyCard.due.getTime()).toBeGreaterThanOrEqual(now.getTime());

    // Higher ratings should schedule further out into the future
    expect(easyCard.due.getTime()).toBeGreaterThan(goodCard.due.getTime());
    expect(goodCard.due.getTime()).toBeGreaterThan(hardCard.due.getTime());
  });

  it("advances card state across multiple successful repetitions", () => {
    const f = fsrs();
    const t0 = new Date("2026-11-07T00:00:00Z");
    let card = createEmptyCard(t0);

    // First review: Good
    const review1 = f.repeat(card, t0);
    card = review1[Rating.Good].card;
    expect(card.reps).toBe(1);

    // Second review: Good (1 day later)
    const t1 = new Date(t0.getTime() + 24 * 60 * 60 * 1000);
    const review2 = f.repeat(card, t1);
    card = review2[Rating.Good].card;
    expect(card.reps).toBe(2);
    expect(card.difficulty).toBeGreaterThan(0);
    expect(card.stability).toBeGreaterThan(0);
  });
});
