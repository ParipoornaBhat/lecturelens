import { AlertTriangle, Clock, Sparkles } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

export type InstitutionBillingInfo = {
  plan?: string | null;
  status?: string | null; // trial | active | past_due | cancelled | suspended
  trialEndsAt?: Date | string | null;
};

/**
 * Checks if the institution's trial period has elapsed.
 */
export function isTrialExpired(institution?: InstitutionBillingInfo | null): boolean {
  if (!institution || institution.status !== "trial" || !institution.trialEndsAt) {
    return false;
  }
  return new Date(institution.trialEndsAt).getTime() <= Date.now();
}

/**
 * Checks whether an institution is in read-only mode due to expired trial or suspended status.
 */
export function isReadOnlyInstitution(institution?: InstitutionBillingInfo | null): boolean {
  if (!institution) return false;
  if (institution.status === "suspended") return true;
  if (institution.status === "trial" && isTrialExpired(institution)) return true;
  return false;
}

export function TrialBanner({
  institution,
  className,
}: {
  institution?: InstitutionBillingInfo | null;
  className?: string;
}) {
  if (!institution) return null;

  const { status, trialEndsAt } = institution;

  // Active paid subscription: nothing to show
  if (status === "active") return null;

  // Suspended account
  if (status === "suspended") {
    return (
      <div
        role="alert"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 border-b border-destructive/20 bg-destructive/10 px-4 py-2.5 text-sm text-destructive dark:border-destructive/30",
          className,
        )}
      >
        <div className="flex items-center gap-2 font-medium">
          <AlertTriangle className="size-4 shrink-0 text-destructive" />
          <span>Your institution account is suspended. Capture, processing and editing are disabled.</span>
        </div>
        <Link
          href="/admin/billing"
          className={cn(buttonVariants({ size: "sm", variant: "destructive" }), "h-7 text-xs font-semibold")}
        >
          Resolve Billing
        </Link>
      </div>
    );
  }

  // Past due account
  if (status === "past_due") {
    return (
      <div
        role="alert"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200",
          className,
        )}
      >
        <div className="flex items-center gap-2 font-medium">
          <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>Payment past due. Update payment method to prevent account suspension.</span>
        </div>
        <Link
          href="/admin/billing"
          className={cn(
            buttonVariants({ size: "sm" }),
            "h-7 bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700",
          )}
        >
          Update Payment
        </Link>
      </div>
    );
  }

  // Trial mode
  if (status === "trial" && trialEndsAt) {
    const trialEnd = new Date(trialEndsAt).getTime();
    const now = Date.now();
    const expired = trialEnd <= now;
    const diffMs = trialEnd - now;
    const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));

    if (expired) {
      return (
        <div
          role="alert"
          className={cn(
            "flex flex-wrap items-center justify-between gap-3 border-b border-rose-500/30 bg-rose-50 px-4 py-2.5 text-sm text-rose-950 dark:border-rose-500/20 dark:bg-rose-950/40 dark:text-rose-200",
            className,
          )}
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>
              <strong>Trial Expired:</strong> Your 14-day Pro trial has ended. Your workspace is currently in{" "}
              <strong>read-only mode</strong>. Upgrade to restore lecture capture and AI generation.
            </span>
          </div>
          <Link
            href="/admin/billing"
            className={cn(
              buttonVariants({ size: "sm" }),
              "h-7 bg-rose-600 text-xs font-semibold text-white shadow-xs hover:bg-rose-700",
            )}
          >
            Upgrade Plan
          </Link>
        </div>
      );
    }

    // Active trial countdown
    return (
      <div
        role="status"
        aria-label="Trial period status"
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 border-b border-indigo-500/20 bg-indigo-50/70 px-4 py-2 text-xs text-indigo-950 dark:border-indigo-400/20 dark:bg-indigo-950/30 dark:text-indigo-200",
          className,
        )}
      >
        <div className="flex items-center gap-2">
          <Sparkles className="size-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span>
            <strong>Pro Trial:</strong> {daysRemaining} {daysRemaining === 1 ? "day" : "days"} remaining. Enjoy full
            access to AI transcription, smart board OCR, and HoD approvals.
          </span>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/admin/billing"
            className="font-medium text-indigo-700 underline underline-offset-2 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-100"
          >
            Upgrade now &rarr;
          </Link>
        </div>
      </div>
    );
  }

  return null;
}
