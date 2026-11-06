import { Suspense } from "react";
import { CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import { EmptyState, PageHeader, PageSkeleton, StatCard } from "@/components/layout/page";
import { requirePagePermission } from "@/server/authz";
import { getApprovalQueue } from "@/server/services/delivery";
import { ApprovalsClient } from "./approvals-client";

export default function HodApprovalsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ApprovalsFeed />
    </Suspense>
  );
}

async function ApprovalsFeed() {
  const user = await requirePagePermission("lectures.approve");
  const items = await getApprovalQueue(user);

  return (
    <div>
      <PageHeader
        eyebrow="Department Review"
        title="Lecture Approvals"
        description="Review, verify, and approve lectures submitted by department faculty before they are delivered to students."
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Awaiting Approval"
          value={items.length}
          hint={items.length > 0 ? "Requires your review" : "Queue is clear"}
          icon={Clock}
          tone={items.length > 0 ? "warning" : "success"}
        />
        <StatCard
          label="Review Policy"
          value="HoD Gate Active"
          hint="Students only receive approved lectures"
          icon={ShieldCheck}
          tone="primary"
        />
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="All caught up!"
          description="There are no lectures currently awaiting approval in your department. Faculty submissions will appear here automatically."
        />
      ) : (
        <ApprovalsClient items={items} />
      )}
    </div>
  );
}
