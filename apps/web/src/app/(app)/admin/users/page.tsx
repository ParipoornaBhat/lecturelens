import { Users } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { NativeSelect } from "@/components/forms/action-form";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { StatusPill } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { can, getScopedDepartmentId, isHod, requireUser } from "@/server/authz";
import { institutionStructure, roleOptions } from "@/server/services/admin";
import { classOptions, listUsersFiltered } from "@lecturelens/core/services/classes";
import { CreateUser, InviteUserDialog, UserRowActions } from "./user-forms";

interface PageProps {
  searchParams: Promise<{
    q?: string;
    role?: string;
    departmentId?: string;
    classGroupId?: string;
    page?: string;
  }>;
}

export default function AdminUsersPage({ searchParams }: PageProps) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UsersList searchParams={searchParams} />
    </Suspense>
  );
}

async function UsersList({ searchParams }: { searchParams: PageProps["searchParams"] }) {
  const user = await requireUser();
  if (!can(user, "users.manage") && !can(user, "classes.manage")) {
    throw new Error("You do not have permission to view people.");
  }

  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const role = typeof sp.role === "string" ? sp.role : "";
  const departmentId = typeof sp.departmentId === "string" ? sp.departmentId : "";
  const classGroupId = typeof sp.classGroupId === "string" ? sp.classGroupId : "";
  const page = Number(sp.page) || 1;

  const isUserHod = isHod(user);
  const scopedDeptId = await getScopedDepartmentId(user);

  const [res, structure, roles, classes] = await Promise.all([
    listUsersFiltered(user.institutionId, {
      q,
      role,
      departmentId,
      classGroupId,
      page,
      isHod: isUserHod,
      hodDepartmentId: scopedDeptId,
    }),
    institutionStructure(user.institutionId),
    roleOptions(),
    classOptions(user.institutionId, scopedDeptId),
  ]);

  const canImpersonate = can(user, "users.impersonate") && !user.impersonator;
  const pages = Math.max(1, Math.ceil(res.total / res.pageSize));

  const qs = (p: number) => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (role) params.set("role", role);
    if (departmentId) params.set("departmentId", departmentId);
    if (classGroupId) params.set("classGroupId", classGroupId);
    params.set("page", String(p));
    return `?${params.toString()}`;
  };

  const branchOptions = isUserHod && scopedDeptId
    ? structure.departments.filter((d) => d.id === scopedDeptId)
    : structure.departments;

  const deptOpts = branchOptions.map((d) => ({ value: d.id, label: `${d.name} (${d.code})` }));
  const classOpts = classes.map((c) => ({ value: c.id, label: c.name }));

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="People"
        description={
          isUserHod
            ? `${res.total} accounts in your branch.`
            : `${res.total} accounts. Suspending an account signs it out everywhere immediately.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <InviteUserDialog
              departments={deptOpts}
              roles={roles}
              classes={classOpts}
              defaultDepartmentId={scopedDeptId}
            />
            <CreateUser
              departments={deptOpts}
              roles={roles}
              classes={classOpts}
            />
          </div>
        }
      />

      <form className="mb-4 flex flex-wrap gap-2 items-center">
        <Input
          name="q"
          defaultValue={q}
          placeholder="Search name, email or roll number…"
          className="h-9 max-w-xs"
        />

        <NativeSelect name="role" defaultValue={role} className="w-36">
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.name}
            </option>
          ))}
        </NativeSelect>

        {!isUserHod && (
          <NativeSelect name="departmentId" defaultValue={departmentId} className="w-44">
            <option value="">All branches</option>
            {structure.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.code})
              </option>
            ))}
          </NativeSelect>
        )}

        <NativeSelect name="classGroupId" defaultValue={classGroupId} className="w-44">
          <option value="">All classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>

        <Button type="submit" variant="outline" className="h-9">
          Filter
        </Button>
      </form>

      {res.rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No people match"
          description="Adjust the search or filters."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Name</TableHead>
                <TableHead>Branch & Class</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="pr-5 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {res.rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="pl-5">
                    <p className="font-medium">{u.name ?? u.email}</p>
                    <p className="text-xs text-muted-foreground">
                      {u.email}
                      {u.rollNumber && ` · ${u.rollNumber}`}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="text-xs space-y-0.5">
                      {u.departmentName && (
                        <p className="font-medium text-foreground">{u.departmentName}</p>
                      )}
                      {u.className && (
                        <Badge variant="outline" className="text-[11px] font-normal">
                          {u.className}
                        </Badge>
                      )}
                      {!u.departmentName && !u.className && (
                        <span className="text-muted-foreground italic">—</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => (
                        <span
                          key={r.key}
                          className="rounded-md bg-accent px-1.5 py-0.5 text-xs text-accent-foreground"
                        >
                          {r.name}
                        </span>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell>
                    <StatusPill status={u.status} />
                  </TableCell>
                  <TableCell className="text-muted-foreground text-xs">
                    {u.lastLoginAt ? formatDate(u.lastLoginAt) : "Never"}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <UserRowActions
                      userId={u.id}
                      name={u.name ?? u.email}
                      status={u.status}
                      roles={u.roles.map((r) => r.key)}
                      allRoles={roles}
                      isSelf={u.id === user.id}
                      isAdmin={u.isAdmin}
                      canImpersonate={canImpersonate}
                      details={{
                        email: u.email,
                        title: u.title,
                        rollNumber: u.rollNumber,
                        departmentId: u.departmentId,
                      }}
                      departments={deptOpts}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm">
          <span className="text-muted-foreground">
            Page {res.page} of {pages}
          </span>
          {res.page > 1 && (
            <Link className="rounded-md border px-3 py-1 hover:bg-muted" href={qs(res.page - 1)}>
              Previous
            </Link>
          )}
          {res.page < pages && (
            <Link className="rounded-md border px-3 py-1 hover:bg-muted" href={qs(res.page + 1)}>
              Next
            </Link>
          )}
        </div>
      )}
    </>
  );
}
