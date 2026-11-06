import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — LectureLens",
  description: "Privacy policy detailing student data protection, tenant isolation, and classroom audio handling.",
};

export default function PrivacyPage() {
  return (
    <div className="py-20">
      <div className="mx-auto max-w-3xl px-5">
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">Privacy Policy</h1>
        <p className="mt-2 text-xs text-muted-foreground">Effective Date: November 2026</p>

        <div className="mt-8 space-y-8 text-sm text-foreground/90 leading-relaxed border-t border-border pt-8">
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">1. Commitment to Academic Privacy</h2>
            <p className="text-muted-foreground">
              LectureLens is built specifically for academic environments. We adhere to the principles of student data
              protection under the Indian Digital Personal Data Protection (DPDP) Act, FERPA, and GDPR. We recognize that
              classroom discussions, blackboard diagrams, and student questions are confidential academic records.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">2. Information We Process</h2>
            <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
              <li>
                <strong>Institutional Account Data:</strong> College name, administrator contact details, faculty and
                student email addresses, branch and section allocations.
              </li>
              <li>
                <strong>Classroom Media:</strong> Audio captures of lectures, slide decks (PDF/PPTX), smart-board vector
                strokes, and chalkboard photographs submitted for OCR.
              </li>
              <li>
                <strong>Generated Learning Content:</strong> Transcripts, structured summaries, quizzes, flashcards,
                and student self-assessment attempts.
              </li>
              <li>
                <strong>Audit & Security Logs:</strong> IP addresses, timestamps, browser signatures, and action logs
                stored to maintain tenant security and trace approvals.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">3. How Information is Used & AI Isolation</h2>
            <p className="text-muted-foreground">
              Audio and media are processed strictly to generate transcription, handwriting recognition, and study
              materials for the enrolled students of that specific course offering.
            </p>
            <div className="rounded-xl border border-indigo-500/20 bg-indigo-50/50 p-4 text-xs text-indigo-950 dark:bg-indigo-950/30 dark:text-indigo-200">
              <strong>Strict Model Isolation:</strong> Your institution&apos;s audio, blackboard notes, and transcripts
              are NEVER utilized to train or fine-tune public foundation AI models. Data transmitted to AI providers
              (Groq, Gemini, OpenRouter) is processed statelessly under zero-retention developer terms.
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">4. Access Control & Signed Media URLs</h2>
            <p className="text-muted-foreground">
              All raw audio recordings and presentation slide assets are stored in isolated object storage and served
              only via short-lived, cryptographically signed URLs. Access is strictly verified on the server against the
              student&apos;s active course enrollment.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">5. Data Retention & Deletion</h2>
            <p className="text-muted-foreground">
              Institutions have complete governance over retention periods. Administrators can permanently purge lecture
              archives, user profiles, and associated audio at any time. When an institution account is closed, all
              tenant data is deleted within 30 days.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-foreground">6. Contact Our Data Protection Officer</h2>
            <p className="text-muted-foreground">
              If you have inquiries concerning data privacy, student records, or compliance certifications, contact us at{" "}
              <a href="mailto:privacy@lecturelens.dev" className="text-primary underline">
                privacy@lecturelens.dev
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
