import Link from "next/link";
import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/components/layout/page";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { requirePagePermission } from "@/server/authz";
import { listAudit } from "@/server/services/admin";

export default function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Audit searchParams={searchParams} />
    </Suspense>
  );
}

const FILTERS = ["", "auth", "lecture", "user", "offering", "course", "role", "settings"];

async function Audit({ searchParams }: { searchParams: PageProps<"/admin/audit">["searchParams"] }) {
  const user = await requirePagePermission("audit.view");
  const sp = await searchParams;
  const action = typeof sp.action === "string" ? sp.action : "";
  const page = Number(sp.page) || 1;
  const res = await listAudit(user.institutionId, { page, action });
  const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
  const qs = (p: number, a = action) => `?${new URLSearchParams({ ...(a && { action: a }), page: String(p) })}`;

  return (
    <>
      <PageHeader eyebrow="Administration" title="Audit log" description="Sign-ins, lecture capture, account and permission changes. Records are append-only." />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <Link
            key={f || "all"}
            href={qs(1, f)}
            className={`rounded-full border px-3 py-1 text-xs capitalize ${f === action ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted"}`}
          >
            {f || "All"}
          </Link>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>Action</TableHead>
              <TableHead className="pr-5">Entity</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {res.rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell className="pl-5 whitespace-nowrap text-muted-foreground">{formatDateTime(a.createdAt)}</TableCell>
                <TableCell>{a.actorName ?? a.actorEmail ?? "System"}</TableCell>
                <TableCell><span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs">{a.action}</span></TableCell>
                <TableCell className="pr-5 font-mono text-xs text-muted-foreground">{a.entityType}{a.entityId ? ` · ${a.entityId.slice(0, 8)}` : ""}</TableCell>
              </TableRow>
            ))}
            {res.rows.length === 0 && (
              <TableRow><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">No entries.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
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
