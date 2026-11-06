import { desc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { navFor } from "@/components/layout/nav";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { can, requireUser } from "@/server/authz";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <Shell>{children}</Shell>
    </Suspense>
  );
}

async function Shell({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const notes = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, user.id))
    .orderBy(desc(notifications.createdAt))
    .limit(30);
  const primaryRole = (["admin", "faculty", "ta", "student"] as const).find((r) => user.roles.includes(r));
  return (
    <AppShell
      user={{
        displayName: user.displayName,
        email: user.email,
        title: user.title,
        roleLabel: user.roleNames.join(" · ") || "No role",
        canCapture: can(user, "lectures.capture") && primaryRole !== "admin" && !user.impersonator,
        impersonatorName: user.impersonator?.name ?? null,
      }}
      nav={navFor(user.roles, user.permissions)}
      notifications={notes.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        link: n.link,
        createdAt: n.createdAt.toISOString(),
        read: !!n.readAt,
      }))}
    >
      {children}
    </AppShell>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen">
      <div className="hidden w-64 border-r bg-sidebar p-4 lg:block">
        <Skeleton className="mb-6 h-8 w-36" />
        <Skeleton className="mb-6 h-10 w-full" />
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="mb-2 h-8 w-full" />
        ))}
      </div>
      <div className="flex-1">
        <div className="h-14 border-b" />
        <div className="mx-auto max-w-7xl p-8">
          <Skeleton className="mb-3 h-7 w-64" />
          <Skeleton className="h-4 w-96" />
        </div>
      </div>
    </div>
  );
}
