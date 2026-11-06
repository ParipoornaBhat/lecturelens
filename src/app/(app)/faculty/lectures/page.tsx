import { Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { NativeSelect } from "@/components/forms/action-form";
import { PageHeader, PageSkeleton } from "@/components/layout/page";
import { LectureTable } from "@/components/lecture/lecture-table";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePagePermission } from "@/server/authz";
import { listTeachingOfferings, unitsForOfferings } from "@/server/services/courses";
import { listLecturesForStaff } from "@/server/services/lectures";

const STATUSES: [string, string][] = [
  ["", "All statuses"],
  ["draft", "Scheduled"],
  ["live", "Recording"],
  ["paused", "Paused"],
  ["ended", "Captured"],
  ["processing", "Processing"],
  ["ready", "Ready for review"],
  ["published", "Published"],
];

export default function LecturesPage({ searchParams }: PageProps<"/faculty/lectures">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Lectures searchParams={searchParams} />
    </Suspense>
  );
}

async function Lectures({ searchParams }: { searchParams: PageProps<"/faculty/lectures">["searchParams"] }) {
  const user = await requirePagePermission("lectures.review");
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const filters = { offeringId: str("offering") || undefined, status: str("status") || undefined, semesterId: str("semester") || undefined, q: str("q") || undefined, page: Number(sp.page) || 1 };
  const [res, offerings] = await Promise.all([listLecturesForStaff(user, filters), listTeachingOfferings(user)]);
  const semestersSeen = [...new Map(offerings.map((o) => [o.semesterId, o.semesterName])).entries()];
  const unitRows = await unitsForOfferings([...new Set(res.rows.map((r) => r.offeringId))]);
  const units: Record<string, { id: string; title: string }[]> = {};
  for (const u of unitRows) (units[u.offeringId] ??= []).push({ id: u.unitId, title: u.title });
  const canCapture = user.permissions.includes("lectures.capture") && !user.impersonator;
  const rows = res.rows.map((r) => ({ ...r, canManage: canCapture && r.facultyId === user.id }));
  const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
  const qs = (p: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries({ offering: filters.offeringId, status: filters.status, semester: filters.semesterId, q: filters.q }).filter(([, v]) => v) as [string, string][]), page: String(p) })}`;

  return (
    <>
      <PageHeader
        title="Lectures"
        description={`${res.total} lecture${res.total === 1 ? "" : "s"} across your courses.`}
        actions={
          user.permissions.includes("lectures.capture") && !user.impersonator && (
            <Link href="/faculty/lectures/new" className={buttonVariants({ size: "lg", className: "h-10" })}><Plus /> New lecture</Link>
          )
        }
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={filters.q} placeholder="Search title or topic…" className="h-9 w-56" />
        <NativeSelect name="offering" defaultValue={filters.offeringId ?? ""} className="w-56">
          <option value="">All courses</option>
          {offerings.map((o) => <option key={o.offeringId} value={o.offeringId}>{o.code} · {o.title} ({o.section})</option>)}
        </NativeSelect>
        <NativeSelect name="semester" defaultValue={filters.semesterId ?? ""} className="w-48">
          <option value="">All semesters</option>
          {semestersSeen.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </NativeSelect>
        <NativeSelect name="status" defaultValue={filters.status ?? ""} className="w-44">
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </NativeSelect>
        <Button type="submit" variant="outline" className="h-9">Apply</Button>
        {(filters.q || filters.offeringId || filters.status || filters.semesterId) && (
          <Link href="/faculty/lectures" className={buttonVariants({ variant: "ghost", className: "h-9" })}>Clear</Link>
        )}
      </form>
      <LectureTable rows={rows} units={units} />
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">Page {res.page} of {pages}</span>
          {res.page > 1 && <Link className="rounded-md border px-3 py-1 hover:bg-muted" href={qs(res.page - 1)}>Previous</Link>}
          {res.page < pages && <Link className="rounded-md border px-3 py-1 hover:bg-muted" href={qs(res.page + 1)}>Next</Link>}
        </div>
      )}
    </>
  );
}
