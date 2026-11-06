import { and, count, desc, eq } from "drizzle-orm";
import { Mail } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { StatusPill } from "@/components/status-badge";
import { db } from "@/db";
import { emailMessages } from "@/db/schema";
import { env } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";

export default function OutboxPage({ searchParams }: PageProps<"/admin/outbox">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Outbox searchParams={searchParams} />
    </Suspense>
  );
}

async function Outbox({ searchParams }: { searchParams: PageProps<"/admin/outbox">["searchParams"] }) {
  const user = await requirePagePermission("settings.manage");
  const sp = await searchParams;
  const openId = typeof sp.open === "string" ? sp.open : null;
  const page = Number(sp.page) || 1;
  const where = eq(emailMessages.institutionId, user.institutionId);
  const [rows, [{ total }], opened] = await Promise.all([
    db.select({ id: emailMessages.id, to: emailMessages.toEmail, subject: emailMessages.subject, kind: emailMessages.kind, status: emailMessages.status, createdAt: emailMessages.createdAt, sentAt: emailMessages.sentAt, error: emailMessages.error }).from(emailMessages).where(where).orderBy(desc(emailMessages.createdAt)).limit(50).offset((page - 1) * 50),
    db.select({ total: count() }).from(emailMessages).where(where),
    openId && /^[0-9a-f-]{36}$/i.test(openId) ? db.select().from(emailMessages).where(and(where, eq(emailMessages.id, openId))).then((r) => r[0]) : Promise.resolve(undefined),
  ]);
  const provider = env().MAIL_PROVIDER;

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Email outbox"
        description={provider === "log" ? "Development mode (MAIL_PROVIDER=log): emails are stored here but not delivered. Set MAIL_PROVIDER to smtp or resend to send them." : `Delivered via ${provider}. Failed emails are retried automatically.`}
      />
      {rows.length === 0 ? (
        <EmptyState icon={Mail} title="No emails yet" description="Lecture deliveries, questions to teachers and reports appear here." />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_520px]">
          <div className="overflow-hidden rounded-xl border bg-card">
            <ul className="divide-y">
              {rows.map((m) => (
                <li key={m.id}>
                  <Link href={`/admin/outbox?open=${m.id}&page=${page}`} className={`block px-5 py-3 hover:bg-muted/50 ${openId === m.id ? "bg-accent/50" : ""}`}>
                    <div className="flex items-center justify-between gap-3">
                      <p className="truncate text-sm font-medium">{m.subject}</p>
                      <StatusPill status={m.status === "completed" ? "active" : m.status === "failed" ? "failed" : "processing"} label={m.status === "completed" ? (provider === "log" ? "Stored" : "Sent") : m.status} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">{m.to} · {m.kind.replace(/_/g, " ")} · {formatDateTime(m.createdAt)}</p>
                    {m.error && <p className="mt-0.5 truncate text-xs text-destructive">{m.error}</p>}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="border-t px-5 py-2 text-xs text-muted-foreground">{total} emails</p>
          </div>
          <div className="h-fit overflow-hidden rounded-xl border bg-card lg:sticky lg:top-20">
            {opened ? (
              <>
                <div className="border-b px-4 py-3 text-sm"><p className="font-medium">{opened.subject}</p><p className="text-xs text-muted-foreground">To {opened.toName ? `${opened.toName} <${opened.toEmail}>` : opened.toEmail}{opened.replyTo ? ` · reply-to ${opened.replyTo}` : ""}</p></div>
                <iframe title="Email preview" sandbox="" srcDoc={opened.html} className="h-[640px] w-full bg-white" />
              </>
            ) : (
              <p className="p-8 text-center text-sm text-muted-foreground">Select an email to preview it.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
