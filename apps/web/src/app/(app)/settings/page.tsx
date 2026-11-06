import { desc, eq } from "drizzle-orm";
import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard } from "@/components/layout/page";
import { db } from "@/db";
import { sessions } from "@/db/schema";
import { formatDateTime } from "@/lib/format";
import { requireUser } from "@/server/authz";
import { PasswordForm, ProfileForm, SignOutOthers } from "./profile-forms";
import { cookies } from "next/headers";
import { hashToken, SESSION_COOKIE } from "@/lib/auth/session";

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={2} />}>
      <Settings />
    </Suspense>
  );
}

async function Settings() {
  const user = await requireUser();
  const devices = await db.select().from(sessions).where(eq(sessions.userId, user.id)).orderBy(desc(sessions.lastSeenAt)).limit(10);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const currentId = token ? hashToken(token) : null;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Profile & security" description={`${user.email} · ${user.roleNames.join(", ")}`} />
      <div className="grid gap-6">
        <SectionCard title="Profile">
          <ProfileForm displayName={user.displayName} title={user.title ?? ""} />
        </SectionCard>
        <SectionCard title="Password" description="Changing your password signs out your other devices.">
          <PasswordForm />
        </SectionCard>
        <SectionCard title="Active sessions" description="Devices currently signed in to your account." actions={devices.length > 1 && !user.impersonator ? <SignOutOthers /> : undefined} bodyClassName="p-0">
          <ul className="divide-y">
            {devices.map((d) => (
              <li key={d.id} className="px-5 py-3 text-sm">
                <p className="flex items-center gap-2 truncate">{d.userAgent ?? "Unknown device"}{d.id === currentId && <span className="rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success">This device</span>}</p>
                <p className="text-xs text-muted-foreground">Last active {formatDateTime(d.lastSeenAt)}{d.ip ? ` · ${d.ip}` : ""}</p>
              </li>
            ))}
          </ul>
        </SectionCard>
      </div>
    </div>
  );
}
