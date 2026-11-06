import { Library } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePagePermission } from "@/server/authz";
import { institutionStructure, listCoursesAdmin } from "@/server/services/admin";
import { CreateCourse } from "./course-forms";
import { CourseRowActions } from "./course-manage";

export default function AdminCoursesPage({ searchParams }: PageProps<"/admin/courses">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Courses searchParams={searchParams} />
    </Suspense>
  );
}

async function Courses({ searchParams }: { searchParams: PageProps<"/admin/courses">["searchParams"] }) {
  const user = await requirePagePermission("courses.manage");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : undefined;
  const [rows, structure] = await Promise.all([listCoursesAdmin(user.institutionId, q), institutionStructure(user.institutionId)]);

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Courses & offerings"
        description="Define courses, open sections each semester, and map faculty and students to them."
        actions={
          <CreateCourse
            departments={structure.departments.map((d) => ({ value: d.id, label: d.name }))}
            programmes={structure.programmes.map((p) => ({ value: p.id, label: p.name }))}
          />
        }
      />
      <form className="mb-4 max-w-sm">
        <Input name="q" defaultValue={q} placeholder="Search by code or title…" className="h-9" />
      </form>
      {rows.length === 0 ? (
        <EmptyState icon={Library} title={q ? "No matching courses" : "No courses yet"} description={q ? "Try a different search." : "Create your first course to get started."} />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Course</TableHead>
                <TableHead>Department</TableHead>
                <TableHead className="text-right">Credits</TableHead>
                <TableHead className="text-right">Sections</TableHead>
                <TableHead className="text-right">Students</TableHead>
                <TableHead className="pr-5"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-5">
                    <Link href={`/admin/courses/${c.id}`} className="font-medium hover:text-primary">
                      <span className="mr-2 font-mono text-xs text-muted-foreground">{c.code}</span>
                      {c.title}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{c.departmentName ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.credits ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.offerings}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.students}</TableCell>
                  <TableCell className="pr-3">
                    <CourseRowActions c={c} departments={structure.departments.map((d) => ({ value: d.id, label: d.name }))} programmes={structure.programmes.map((p) => ({ value: p.id, label: p.name }))} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
