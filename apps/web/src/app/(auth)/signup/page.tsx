import type { Metadata } from "next";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = {
  title: "Start Free Trial — LectureLens",
  description: "Create an institution account with a 14-day free Pro trial. No credit card required.",
};

export default function SignupPage() {
  return (
    <div>
      <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/20 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
        14-day Pro trial · No credit card required
      </div>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">Set up your institution</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Get instant access to AI lecture transcription, smart board OCR, and collaborative student revision hubs.
      </p>

      <SignupForm />
    </div>
  );
}
