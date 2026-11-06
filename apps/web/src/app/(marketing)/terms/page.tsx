import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service — LectureLens",
  description: "Terms of Service and legal agreements for colleges, universities, faculty, and students.",
};

export default function TermsPage() {
  return (
    <div className="py-20">
      <div className="mx-auto max-w-3xl px-5">
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Terms of Service</h1>
        <p className="mt-2 text-xs text-muted-foreground">Effective Date: November 2026</p>

        <div className="mt-8 space-y-8 text-sm text-foreground/90 leading-relaxed border-t border-border pt-8">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">1. Institutional Subscriptions & Accounts</h2>
            <p className="text-muted-foreground">
              LectureLens provides classroom capture, smart-board transcription, and study hub software to academic
              institutions. By creating an institution account, the individual registering warrants that they possess
              the requisite institutional authority to bind the college or school to these Terms.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">2. Audio Recording & Classroom Consent</h2>
            <p className="text-muted-foreground">
              Classroom audio, handwriting, and slide presentations captured using LectureLens require appropriate
              notice and consent in compliance with applicable local laws and institutional regulations. Faculty members
              must confirm student recording notices prior to initiating live session capture.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">3. Editorial Review Gate & Accuracy</h2>
            <p className="text-muted-foreground">
              LectureLens incorporates artificial intelligence to generate draft lecture notes, flashcards, and quizzes.
              Our platform enforces a human-in-the-loop review gate: all generated materials remain unpublished drafts
              until reviewed and approved by authorized faculty or Heads of Department (HoD). The institution retains
              responsibility for final published curricula.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">4. Intellectual Property & Course Content</h2>
            <p className="text-muted-foreground">
              All audio recordings, slides, blackboard vector strokes, and syllabi uploaded to LectureLens remain the
              exclusive intellectual property of the institution and its faculty. LectureLens does not use institutional
              classroom recordings to train publicly accessible foundation models.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">5. Free Trials, Billing & Cancellation</h2>
            <p className="text-muted-foreground">
              Self-serve registrations receive a 14-day free trial on Department Pro limits. Upon expiration, accounts
              enter a read-only mode where existing archives remain accessible. Paid subscriptions renew automatically on
              a monthly or annual cycle unless cancelled prior to renewal in the Admin Billing portal.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">6. Service Availability & Support</h2>
            <p className="text-muted-foreground">
              We strive to maintain 99.9% uptime for the LectureLens cloud service. Campus Enterprise plans receive
              dedicated SLA guarantees and prioritized support channels.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">7. Contact Information</h2>
            <p className="text-muted-foreground">
              For questions regarding institutional licensing or legal matters, please reach out to{" "}
              <a href="mailto:legal@lecturelens.dev" className="text-primary underline">
                legal@lecturelens.dev
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
