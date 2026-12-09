import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import { eq } from "drizzle-orm";

import { db } from "@/db";
import { plans as plansTable } from "@/db/schema";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "cn";

export const metadata: Metadata = {
  title: "Pricing & Plans — LectureLens",
  description:
    "Transparent pricing for institutions. Start with a 14-day free Pro trial, or scale across your entire campus.",
};

const DEFAULT_PLANS = [
  {
    key: "free",
    name: "Free Trial",
    priceInrPaise: 0,
    interval: "month",
    seatLimit: 15,
    aiMinutesLimit: 120,
    features: [
      "Up to 15 students & teachers",
      "2 hours AI audio transcription/mo",
      "Basic summaries & quizzes",
      "Community support",
    ],
    isPublic: true,
  },
  {
    key: "pro",
    name: "Department Pro",
    priceInrPaise: 499900,
    interval: "month",
    seatLimit: 150,
    aiMinutesLimit: 1800,
    features: [
      "Up to 150 students & faculty",
      "30 hours AI transcription/mo",
      "Smart board OCR & diagram reading",
      "FSRS Flashcards & spaced repetition",
      "HoD review & approval workflow",
      "Kannada & Hindi translations",
      "Priority email & chat support",
    ],
    isPublic: true,
  },
  {
    key: "campus",
    name: "Campus Enterprise",
    priceInrPaise: 1999900,
    interval: "month",
    seatLimit: 1500,
    aiMinutesLimit: 15000,
    features: [
      "Up to 1,500 active users",
      "250 hours transcription/mo",
      "Unlimited classes & branches",
      "LMS sync & custom exports",
      "Dedicated onboarding & SLA",
      "Custom domain & institution branding",
      "Dedicated account manager",
    ],
    isPublic: true,
  },
];

export default function PricingPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-sm text-muted-foreground">Loading pricing...</div>}>
      <PricingContent />
    </Suspense>
  );
}

async function PricingContent() {
  // Plans come from the database: wait for the request so this never runs during the build.
  await connection();
  let plans = await db.select().from(plansTable).where(eq(plansTable.isPublic, true)).orderBy(plansTable.priceInrPaise);

  if (plans.length === 0) {
    plans = DEFAULT_PLANS as unknown as typeof plans;
  }

  return (
    <div className="py-20">
      <div className="mx-auto max-w-6xl px-5 text-center">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3.5 py-1 text-xs font-semibold text-primary">
          <Sparkles className="size-3.5" />
          <span>Simple, predictable institutional pricing</span>
        </div>
        <h1 className="mt-4 text-4xl font-bold tracking-tight md:text-5xl">Invest in classroom intelligence</h1>
        <p className="mx-auto mt-3 max-w-2xl text-muted-foreground text-pretty">
          Every plan includes our teacher approval review gate, smart board vector recording, and student study hubs.
          All accounts start on a 14-day Pro trial.
        </p>
      </div>

      {/* Pricing Cards */}
      <div className="mx-auto mt-16 max-w-6xl px-5">
        <div className="grid gap-8 lg:grid-cols-3">
          {plans.map((plan) => {
            const isPro = plan.key === "pro";
            const price =
              plan.priceInrPaise === 0
                ? "₹0"
                : `₹${(plan.priceInrPaise / 100).toLocaleString("en-IN")}`;
            const features = (plan.features as string[]) || [];

            return (
              <Card
                key={plan.key}
                className={cn(
                  "relative flex flex-col p-8 transition shadow-xs",
                  isPro
                    ? "border-primary bg-card ring-2 ring-primary/20 shadow-xl"
                    : "border-border bg-card hover:border-border/80",
                )}
              >
                {isPro && (
                  <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-primary px-3 py-0.5 text-xs font-semibold text-primary-foreground shadow-xs">
                    Most Popular · 14-Day Free Trial
                  </span>
                )}

                <div>
                  <h3 className="text-xl font-bold text-foreground">{plan.name}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {plan.key === "free"
                      ? "For individual instructors evaluating LectureLens."
                      : plan.key === "pro"
                        ? "For departments, colleges, and academic cohorts."
                        : "For universities, multi-campus institutes, and colleges."}
                  </p>
                  <div className="mt-6 flex items-baseline gap-1">
                    <span className="text-4xl font-extrabold tracking-tight text-foreground">{price}</span>
                    <span className="text-xs text-muted-foreground">/{plan.interval}</span>
                  </div>
                  <p className="mt-2 text-xs font-medium text-primary">
                    {plan.seatLimit} seats · {Math.round(plan.aiMinutesLimit / 60)} hrs AI audio/month
                  </p>
                </div>

                <div className="my-8 border-t border-border" />

                <ul className="flex-1 space-y-3 text-xs text-muted-foreground">
                  {features.map((f, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <Check className="size-4 shrink-0 text-emerald-500 mt-0.5" />
                      <span className="text-foreground/90">{f}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-8">
                  {plan.key === "campus" ? (
                    <Link
                      href="/contact"
                      className={cn(
                        buttonVariants({ variant: "outline", size: "lg" }),
                        "w-full h-11 text-sm font-semibold",
                      )}
                    >
                      Contact College Sales
                    </Link>
                  ) : (
                    <Link
                      href="/signup"
                      className={cn(
                        buttonVariants({ variant: isPro ? "default" : "outline", size: "lg" }),
                        "w-full h-11 text-sm font-semibold shadow-xs",
                      )}
                    >
                      {isPro ? "Start 14-Day Free Pro Trial" : "Get Started Free"}
                    </Link>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Pricing FAQ */}
      <div className="mx-auto mt-24 max-w-4xl px-5">
        <h2 className="text-2xl font-bold tracking-tight text-center">Billing & Licensing FAQ</h2>
        <div className="mt-8 space-y-4">
          {[
            {
              q: "Can we get GST invoices for our institution?",
              a: "Yes. During checkout and in your institutional billing portal, you can input your college GSTIN and legal billing address. Automated GST-compliant tax invoices are generated for every cycle.",
            },
            {
              q: "What happens when our 14-day trial ends?",
              a: "Your account gracefully switches to read-only mode. All past lectures, notes, and quiz data remain permanently accessible to you and your students. To capture new lectures or generate AI notes, simply upgrade to Department Pro or Campus.",
            },
            {
              q: "Can we purchase additional seats or AI hours?",
              a: "Yes. You can add extra seat packages and AI processing hour blocks directly from your Admin Billing dashboard or by contacting sales.",
            },
            {
              q: "Can we pay via Purchase Order (PO) or NEFT / RTGS?",
              a: "Yes, for annual Campus Enterprise subscriptions, we support institutional POs, direct wire transfers, NEFT, and RTGS with net-30 payment terms.",
            },
          ].map((item, idx) => (
            <div key={idx} className="rounded-xl border border-border bg-card p-5">
              <h4 className="text-sm font-semibold text-foreground">{item.q}</h4>
              <p className="mt-2 text-xs text-muted-foreground leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
