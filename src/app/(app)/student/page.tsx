import { BookOpenText, GraduationCap, ListChecks, NotebookText } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { StudentLectureList } from "@/components/student/lecture-list";
import { requirePagePermission } from "@/server/authz";
import { listEnrolledOfferings } from "@/server/services/courses";
import { publishedLecturesForStudent } from "@/server/services/learning";

export default function StudentDashboardPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const user = await requirePagePermission("learning.access");
  const [courses, lectures] = await Promise.all([listEnrolledOfferings(user), publishedLecturesForStudent(user.id)]);
  const quizzes = lectures.filter((l) => l.quiz);
  const done = quizzes.filter((l) => l.quiz!.attempted);
  const todo = quizzes.filter((l) => l.quiz!.required && !l.quiz!.attempted);
  const unread = lectures.filter((l) => !l.viewed).length;

  return (
    <>
      <PageHeader eyebrow="Student" title={`Hello, ${user.displayName.split(" ")[0]}`} description="Notes, slides, board pages and quizzes from your lectures — ready the same day." />
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Enrolled courses" value={courses.length} icon={GraduationCap} tone="primary" />
        <StatCard label="Lectures available" value={lectures.length} icon={NotebookText} hint={unread ? `${unread} not opened yet` : "All caught up"} />
        <StatCard label="Quizzes completed" value={`${done.length}/${quizzes.length}`} icon={ListChecks} tone="success" />
        <StatCard label="Required quizzes to do" value={todo.length} icon={BookOpenText} tone={todo.length ? "warning" : "default"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <SectionCard title="Recent lectures" bodyClassName="p-0">
          {lectures.length === 0 ? (
            <EmptyState className="m-5" icon={BookOpenText} title="Nothing published yet" description="When your teachers send a lecture, it appears here and in your college email." />
          ) : (
            <StudentLectureList rows={lectures.slice(0, 12)} />
          )}
        </SectionCard>
        <div className="grid content-start gap-6">
          {lectures.some((l) => l.saved) && (
            <SectionCard title="Saved for later" bodyClassName="p-0">
              <StudentLectureList rows={lectures.filter((l) => l.saved)} />
            </SectionCard>
          )}
          {todo.length > 0 && (
            <SectionCard title="Required quizzes" bodyClassName="p-0">
              <StudentLectureList rows={todo} />
            </SectionCard>
          )}
          <SectionCard title="My courses" bodyClassName="p-0">
            <ul className="divide-y">
              {courses.map((c) => (
                <li key={c.offeringId}>
                  <Link href={`/student/courses/${c.offeringId}`} className="block px-5 py-3 hover:bg-muted/50">
                    <p className="truncate text-sm font-medium"><span className="mr-2 font-mono text-xs text-muted-foreground">{c.code}</span>{c.title}</p>
                    <p className="text-xs text-muted-foreground">{lectures.filter((l) => l.offeringId === c.offeringId).length} lectures available</p>
                  </Link>
                </li>
              ))}
              {courses.length === 0 && <li className="px-5 py-6 text-sm text-muted-foreground">Not enrolled in any course yet.</li>}
            </ul>
          </SectionCard>
        </div>
      </div>
    </>
  );
}
