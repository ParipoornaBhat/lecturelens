import type * as s from "./schema";

type PlanRow = typeof s.plans.$inferInsert;

/**
 * The pricing plans every database needs (production bootstrap and the demo seeds).
 * Razorpay plan ids are environment-specific, so they are not set here.
 */
export const DEFAULT_PLANS: Omit<PlanRow, "razorpayPlanId">[] = [
  {
    key: "free",
    name: "Free Trial",
    priceInrPaise: 0,
    interval: "month",
    seatLimit: 15,
    aiMinutesLimit: 120,
    features: ["Up to 15 students & teachers", "2 hours AI audio transcription/mo", "Basic summaries & quizzes", "Community support"],
    isPublic: true,
  },
  {
    key: "pro",
    name: "Department Pro",
    priceInrPaise: 499900, // ₹4,999/mo
    interval: "month",
    seatLimit: 150,
    aiMinutesLimit: 1800,
    features: ["Up to 150 students & faculty", "30 hours AI transcription/mo", "Smart board OCR & diagram reading", "FSRS Flashcards & spaced repetition", "HoD review & approval workflow", "Priority support"],
    isPublic: true,
  },
  {
    key: "campus",
    name: "Campus Enterprise",
    priceInrPaise: 1999900, // ₹19,999/mo
    interval: "month",
    seatLimit: 1500,
    aiMinutesLimit: 15000,
    features: ["Up to 1,500 active users", "250 hours transcription/mo", "Unlimited classes & branches", "LMS sync & custom exports", "Dedicated onboarding & SLA"],
    isPublic: true,
  },
];
