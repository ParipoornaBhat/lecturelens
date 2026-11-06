import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Building2, GraduationCap, Users } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getInvitationByToken } from "@/lib/services/invitations";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = {
  title: "Accept Invitation — LectureLens",
  description: "Accept your invitation to join your college or university on LectureLens.",
};

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<div className="text-center text-sm text-muted-foreground">Loading invitation...</div>}>
      <InviteContent params={params} />
    </Suspense>
  );
}

async function InviteContent({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await getInvitationByToken(token);

  if (!invite) {
    return (
      <div className="text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
          !
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Invitation Expired or Invalid</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This invitation link has expired or has already been accepted. Please contact your administrator for a new
          invitation.
        </p>
        <div className="mt-6">
          <Link href="/login" className={buttonVariants({ variant: "outline" })}>
            Back to Sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
        <Building2 className="size-3.5" />
        {invite.institution.name}
      </div>

      <h1 className="mt-3 text-2xl font-semibold tracking-tight">You&apos;re invited to join</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Join as <strong className="text-foreground">{invite.roleName}</strong>
        {invite.departmentName && (
          <span>
            {" "}in <strong className="text-foreground">{invite.departmentName}</strong>
          </span>
        )}
        {invite.classGroupName && (
          <span>
            {" "}for class <strong className="text-foreground">{invite.classGroupName}</strong>
          </span>
        )}
        .
      </p>

      <InviteForm token={token} defaultEmail={invite.email} />
    </div>
  );
}
