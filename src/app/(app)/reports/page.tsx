import { FileBarChart, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NativeSelect } from "@/components/forms/action-form";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, formatDuration } from "@/lib/format";
import { requireUser } from "@/server/authz";
import { courseReport, reportableOfferings, usageReport } from "@/server/services/analytics";
import { getSettings } from "@/server/services/admin";
import { EmailUsageForm, PrintButton } from "./report-actions";

export default function ReportsPage({ searchParams }: PageProps<"/reports">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Reports searchParams={searchParams} />
    </Suspense>
  );
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

async function Reports({ searchParams }: { searchParams: PageProps<"/reports">["searchParams"] }) {
  const user = await requireUser();
  const canAll = user.permissions.includes("reports.view");
  if (!canAll && !user.permissions.includes("analytics.course")) redirect("/access-denied");
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const tab = str("tab") === "usage" && canAll ? "usage" : "course";
  const offerings = await reportableOfferings(user);

  const tabs = (
    <div className="no-print mb-6 flex gap-1 border-b">
      {[["course", "Course semester report"], ...(canAll ? [["usage", "Institution usage report"]] : [])].map(([k, label]) => (
        <Link key={k} href={`/reports?tab=${k}`} className={`-mb-px border-b-2 px-3 py-2.5 text-sm ${tab === k ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
          {label}
        </Link>
      ))}
    </div>
  );

  if (tab === "usage") {
    const now = new Date();
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastOfMonth = new Date(now.getFullYear(), now.getMonth(), 0);
    const from = str("from") || iso(firstOfMonth);
    const to = str("to") || iso(lastOfMonth);
    const [r, settings] = await Promise.all([usageReport(user.institutionId, { from: new Date(from), to: new Date(`${to}T23:59:59`) }), getSettings(user.institutionId)]);
    return (
      <>
        <PageHeader title="Reports" description="Usage and engagement across the institution." />
        {tabs}
        <form className="no-print mb-6 flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value="usage" />
          <label className="grid gap-1 text-xs text-muted-foreground">From<Input type="date" name="from" defaultValue={from} className="h-9" /></label>
          <label className="grid gap-1 text-xs text-muted-foreground">To<Input type="date" name="to" defaultValue={to} className="h-9" /></label>
          <Button type="submit" variant="outline" className="h-9">Update</Button>
          <PrintButton />
        </form>
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="rounded-xl border bg-card p-6">
            <h2 className="text-lg font-semibold">Usage report · {formatDate(from)} – {formatDate(to)}</h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-4">
              {[
                ["Lectures recorded", r.totals.lectures],
                ["Teaching time", formatDuration(r.totals.ms)],
                ["Sent to students", r.totals.sent],
                ["Students reached", r.totals.studentsReached],
                ["Visits", r.totals.visits],
                ["Quiz attempts", r.totals.quizAttempts],
                ["Average score", r.totals.avgScorePct != null ? `${r.totals.avgScorePct}%` : "—"],
                ["Questions asked", r.totals.questions],
              ].map(([k, v]) => (
                <div key={k as string} className="rounded-lg bg-surface p-3">
                  <p className="text-xs text-muted-foreground">{k}</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{v}</p>
                </div>
              ))}
            </div>
            <table className="mt-6 w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="py-2 font-medium">Department</th><th className="py-2 text-right font-medium">Lectures</th><th className="py-2 text-right font-medium">Teaching time</th><th className="py-2 text-right font-medium">Faculty</th><th className="py-2 text-right font-medium">Sent</th></tr></thead>
              <tbody className="divide-y">
                {r.departments.map((d) => (
                  <tr key={d.department}><td className="py-2">{d.department}</td><td className="py-2 text-right tabular-nums">{d.lectures}</td><td className="py-2 text-right tabular-nums">{formatDuration(d.ms)}</td><td className="py-2 text-right tabular-nums">{d.faculty}</td><td className="py-2 text-right tabular-nums">{d.sent}</td></tr>
                ))}
                {r.departments.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">No lectures in this period.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="no-print h-fit rounded-xl border bg-card p-5">
            <h3 className="font-medium">Send to the Principal</h3>
            <p className="mt-1 text-sm text-muted-foreground">Emails this report. The address is remembered for next month.</p>
            <EmailUsageForm from={from} to={to} defaultEmail={String(settings["reports.principal_email"] ?? "")} />
          </div>
        </div>
      </>
    );
  }

  // Course semester report
  const offeringId = str("offering") || offerings[0]?.id || "";
  const selected = offerings.find((o) => o.id === offeringId);
  const from = str("from") || (selected?.startsOn ?? iso(new Date(Date.now() - 120 * 86_400_000)));
  const to = str("to") || (selected?.endsOn ?? iso(new Date()));
  const r = selected ? await courseReport(user.institutionId, selected.id, { from: new Date(from), to: new Date(`${to}T23:59:59`) }) : null;
  const t = r?.totals;

  return (
    <>
      <PageHeader title="Reports" description="Semester reports per course for NAAC / NBA documentation — save as PDF or download as a spreadsheet, for any date range." />
      {tabs}
      {offerings.length === 0 ? (
        <EmptyState icon={FileBarChart} title="No courses to report on" />
      ) : (
        <>
          <form className="no-print mb-6 flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs text-muted-foreground">Course
              <NativeSelect name="offering" defaultValue={offeringId} className="w-72">
                {offerings.map((o) => <option key={o.id} value={o.id}>{o.code} · {o.title} ({o.section}) — {o.semester}</option>)}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs text-muted-foreground">From<Input type="date" name="from" defaultValue={from} className="h-9" /></label>
            <label className="grid gap-1 text-xs text-muted-foreground">To<Input type="date" name="to" defaultValue={to} className="h-9" /></label>
            <Button type="submit" variant="outline" className="h-9">Update</Button>
            <PrintButton />
            <a href={`/api/reports/course?offering=${offeringId}&from=${from}&to=${to}`} className={buttonVariants({ variant: "outline", className: "h-9" })}><FileSpreadsheet /> Spreadsheet</a>
          </form>
          {r && t && (
            <article className="rounded-xl border bg-card p-6 print:border-0 print:p-0">
              <header className="border-b pb-4">
                <p className="text-sm text-muted-foreground">{r.course.institution}{r.course.department ? ` · ${r.course.department}` : ""}</p>
                <h2 className="mt-1 text-xl font-semibold">Semester report — {r.course.code} {r.course.title} (Section {r.course.section})</h2>
                <p className="mt-1 text-sm text-muted-foreground">{r.course.semester} · {formatDate(r.range.from)} – {formatDate(r.range.to)} · {r.enrolled} students enrolled</p>
              </header>
              <table className="mt-5 w-full text-sm">
                <thead><tr className="bg-surface text-left"><th className="px-3 py-2 font-medium">Measure</th><th className="px-3 py-2 text-right font-medium">Value</th><th className="px-3 py-2 font-medium">What it shows</th></tr></thead>
                <tbody className="divide-y">
                  {[
                    ["Lectures recorded / teaching hours", `${t.lectures} / ${(t.teachingMs / 3_600_000).toFixed(1)} h`, "ICT-enabled teaching actually delivered"],
                    ["Notes & recaps published and sent", `${t.notesPublished} / ${t.sent}`, "Learning material provided for every session"],
                    ["Whiteboard and slide pages captured", `${t.pages} / ${t.slides}`, "Teaching material preserved for each lecture"],
                    ["Quizzes, attempts, average score", `${t.quizzes}, ${t.attempts}, ${t.avgPct != null ? `${t.avgPct}%` : "—"}`, "Continuous assessment and learning outcomes"],
                    ["Students reached (avg) / returning", `${t.avgReachPct != null ? `${t.avgReachPct}%` : "—"} / ${t.returning}`, "Student engagement beyond the classroom"],
                    ["Questions asked / sent to teacher", `${t.asked} / ${t.toTeacher}`, "Where students struggle; teacher–student interaction"],
                  ].map(([m, v, w]) => (
                    <tr key={m}><td className="px-3 py-2">{m}</td><td className="px-3 py-2 text-right font-medium tabular-nums">{v}</td><td className="px-3 py-2 text-muted-foreground">{w}</td></tr>
                  ))}
                </tbody>
              </table>
              <h3 className="mt-8 mb-2 font-medium">Teaching by faculty</h3>
              <table className="w-full text-sm">
                <tbody className="divide-y">
                  {r.byFaculty.map((f) => <tr key={f.name}><td className="py-1.5">{f.name}</td><td className="py-1.5 text-right tabular-nums">{f.lectures} lectures</td><td className="py-1.5 text-right tabular-nums">{formatDuration(f.ms)}</td></tr>)}
                </tbody>
              </table>
              <h3 className="mt-8 mb-2 font-medium">Lecture log</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-xs">
                  <thead><tr className="bg-surface text-left"><th className="px-2 py-2 font-medium">Date</th><th className="px-2 py-2 font-medium">Lecture</th><th className="px-2 py-2 font-medium">Faculty</th><th className="px-2 py-2 text-right font-medium">Duration</th><th className="px-2 py-2 text-right font-medium">Pages</th><th className="px-2 py-2 text-right font-medium">Reached</th><th className="px-2 py-2 text-right font-medium">Quiz avg</th><th className="px-2 py-2 text-right font-medium">Questions</th></tr></thead>
                  <tbody className="divide-y">
                    {r.log.map((l) => (
                      <tr key={l.id}>
                        <td className="px-2 py-1.5 whitespace-nowrap">{formatDate(l.date)}</td>
                        <td className="px-2 py-1.5">{l.title}{!l.sent && <span className="ml-1 text-muted-foreground">(not sent)</span>}</td>
                        <td className="px-2 py-1.5">{l.faculty}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{formatDuration(l.durationMs)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{l.pages + l.slides}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{l.reached}/{r.enrolled}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{l.avgPct != null ? `${l.avgPct}%` : "—"}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{l.asked}</td>
                      </tr>
                    ))}
                    {r.log.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-muted-foreground">No lectures in this period.</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="mt-6 text-xs text-muted-foreground">Supports evidence for NAAC Criterion II (Teaching–Learning and Evaluation) and NBA teaching–learning criteria. How these records are used in a submission is the institution&apos;s decision.</p>
            </article>
          )}
        </>
      )}
    </>
  );
}
