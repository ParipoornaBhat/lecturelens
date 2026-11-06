import { Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { NativeSelect } from "@/components/forms/action-form";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { StatusPill } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { can, requirePagePermission } from "@/server/authz";
import { institutionStructure, listUsersAdmin, roleOptions } from "@/server/services/admin";
import { CreateUser, UserRowActions } from "./user-forms";

export default function AdminUsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UsersList searchParams={searchParams} />
    </Suspense>
  );
}

async function UsersList({ searchParams }: { searchParams: PageProps<"/admin/users">["searchParams"] }) {
  const user = await requirePagePermission("users.manage");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const role = typeof sp.role === "string" ? sp.role : "";
  const page = Number(sp.page) || 1;
  const [res, structure, roles] = await Promise.all([listUsersAdmin(user.institutionId, { q, role, page }), institutionStructure(user.institutionId), roleOptions()]);
  const canImpersonate = can(user, "users.impersonate") && !user.impersonator;
  const pages = Math.max(1, Math.ceil(res.total / res.pageSize));
  const qs = (p: number) => `?${new URLSearchParams({ ...(q && { q }), ...(role && { role }), page: String(p) })}`;

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="People"
        description={`${res.total} accounts. Suspending an account signs it out everywhere immediately.`}
        actions={<CreateUser departments={structure.departments.map((d) => ({ value: d.id, label: d.name }))} roles={roles} />}
      />
      <form className="mb-4 flex flex-wrap gap-2">
        <Input name="q" defaultValue={q} placeholder="Search name, email or roll number…" className="h-9 max-w-xs" />
        <NativeSelect name="role" defaultValue={role} className="w-44">
          <option value="">All roles</option>
          {roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
        </NativeSelect>
        <Button type="submit" variant="outline" className="h-9">Filter</Button>
      </form>
      {res.rows.length === 0 ? (
        <EmptyState icon={Users} title="No people match" description="Adjust the search or role filter." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Name</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="pr-5 text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {res.rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="pl-5">
                    <p className="font-medium">{u.name ?? u.email}</p>
                    <p className="text-xs text-muted-foreground">{u.email}{u.rollNumber && ` · ${u.rollNumber}`}</p>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => <span key={r.key} className="rounded-md bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">{r.name}</span>)}
                    </div>
                  </TableCell>
                  <TableCell><StatusPill status={u.status} /></TableCell>
                  <TableCell className="text-muted-foreground">{u.lastLoginAt ? formatDate(u.lastLoginAt) : "Never"}</TableCell>
                  <TableCell className="pr-5 text-right">
                    <UserRowActions userId={u.id} name={u.name ?? u.email} status={u.status} roles={u.roles.map((r) => r.key)} allRoles={roles} isSelf={u.id === user.id} isAdmin={u.isAdmin} canImpersonate={canImpersonate} details={{ email: u.email, title: u.title, rollNumber: u.rollNumber, departmentId: u.departmentId }} departments={structure.departments.map((d) => ({ value: d.id, label: d.name }))} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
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
