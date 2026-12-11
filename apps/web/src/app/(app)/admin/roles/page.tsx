import { Suspense } from "react";
import { PageHeader, PageSkeleton } from "@/components/layout/page";
import { LOCKED_ADMIN_PERMISSIONS, PERMISSIONS } from "@/lib/permissions";
import { requirePagePermission } from "@/server/authz";
import { roleMatrix } from "@/server/services/admin";
import { PermissionToggle } from "./permission-toggle";
import { CreateRole, RoleHeaderMenu } from "./role-forms";

export default function RolesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Roles />
    </Suspense>
  );
}

async function Roles() {
  await requirePagePermission("roles.manage");
  const matrix = await roleMatrix();
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Roles & permissions"
        description="Built-in roles cover most institutions; add custom roles (e.g. Head of Department, Exam Coordinator) for anything else. Permissions are enforced on the server for every request, and course-level access additionally requires assignment (staff) or enrollment (students)."
        actions={<CreateRole roles={matrix.map((r) => ({ key: r.key, name: r.name }))} />}
      />
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm" style={{ minWidth: 360 + matrix.length * 130 }}>
          <thead>
            <tr className="border-b bg-surface align-top">
              <th className="sticky left-0 z-10 bg-surface px-5 py-3 text-left font-medium">Permission</th>
              {matrix.map((r) => (
                <th key={r.key} className="w-32 px-3 py-3 text-center font-medium">
                  <div className="flex items-start justify-center gap-1">
                    <div>
                      <p className="leading-tight">{r.name}</p>
                      <p className="mt-0.5 text-[11px] font-normal text-muted-foreground">
                        {r.isSystem ? "Built-in" : "Custom"} · {r.members} {r.members === 1 ? "person" : "people"}
                      </p>
                    </div>
                    {!r.isSystem && <RoleHeaderMenu roleKey={r.key} name={r.name} description={r.description} members={r.members} />}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {Object.entries(PERMISSIONS).map(([perm, desc]) => (
              <tr key={perm} className="hover:bg-muted/40">
                <td className="sticky left-0 z-10 bg-card px-5 py-3">
                  <p className="font-mono text-xs">{perm}</p>
                  <p className="text-xs text-muted-foreground">{desc}</p>
                </td>
                {matrix.map((r) => {
                  const locked = r.key === "admin" && (LOCKED_ADMIN_PERMISSIONS as string[]).includes(perm);
                  return (
                    <td key={r.key} className="px-3 py-3 text-center">
                      <PermissionToggle roleKey={r.key} permission={perm} enabled={r.permissions.includes(perm)} locked={locked} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Tip: grant <span className="font-mono">users.impersonate</span> sparingly. “View as” sessions use the user’s own permissions, last 60 minutes, can&apos;t target administrators, and are recorded in the audit log.
      </p>
    </>
  );
}
