"use client";

import { Eye, LogOut } from "lucide-react";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { stopImpersonationAction } from "@/server/actions/impersonation";

/** Always-visible notice while an administrator is viewing the portal as someone else. */
export function ImpersonationBanner({ viewingAs, adminName }: { viewingAs: string; adminName: string }) {
  const [pending, start] = useTransition();
  return (
    <div role="status" className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warning px-4 py-2 text-sm text-warning-foreground">
      <Eye className="size-4" />
      <span>
        <strong>{adminName}</strong>, you&apos;re viewing as <strong>{viewingAs}</strong>. You&apos;re using their account exactly as they see it.
      </span>
      <Button size="sm" variant="secondary" className="h-7" disabled={pending} onClick={() => start(async () => { await stopImpersonationAction(); })}>
        <LogOut /> Return to my account
      </Button>
    </div>
  );
}
