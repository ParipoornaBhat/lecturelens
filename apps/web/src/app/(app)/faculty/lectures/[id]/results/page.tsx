import { Download, Eye, GraduationCap, MailOpen, MessageCircleQuestion, Repeat, Users } from "lucide-react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader, PageSkeleton, SectionCard, StatCard } from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { getLectureForUser, requireUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { lectureResults } from "@/server/services/analytics";
import { QuestionReplies, StudentTable } from "./results-client";

export default function ResultsPage({ params }: PageProps<"/faculty/lectures/[id]/results">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Results params={params} />
    </Suspense>
  );
}

async function Results({ params }: { params: PageProps<"/faculty/lectures/[id]/results">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const lecture = await getLectureForUser(user, id, "review").catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const r = await lectureResults(lecture.id);
  const pct = (n: number) => (r.enrolled ? Math.round((n / r.enrolled) * 100) : 0);
  const missed = [...r.perQuestion].filter((q) => q.answered).sort((a, b) => a.correct / a.answered - b.correct / b.answered);

  return (
    <>
      <PageHeader
        back={{ href: `/faculty/lectures/${lecture.id}`, label: "Lecture overview" }}
        eyebrow="Results"
        title={lecture.title}
        description={r.lecture.sentAt ? `Sent ${formatDateTime(r.lecture.sentAt)} to ${r.sent} students.` : "Not sent to students yet."}
        actions={
          <a href={`/api/lectures/${lecture.id}/results`} className={buttonVariants({ variant: "outline" })}>
            <Download /> Export spreadsheet
          </a>
        }
      />
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Enrolled" value={r.enrolled} icon={Users} />
        <StatCard label="Opened" value={`${r.opened}`} hint={`${pct(r.opened)}% of the class`} icon={MailOpen} tone="primary" />
        <StatCard label="Came back" value={r.returning} hint="Opened on more than one day" icon={Repeat} />
        <StatCard label="Attempted quiz" value={r.quiz ? `${r.attempted}` : "—"} hint={r.quiz ? `${r.enrolled - r.attempted} not attempted${r.quiz.required ? " · required" : ""}` : "No quiz"} icon={GraduationCap} tone="success" />
        <StatCard label="Class average" value={r.averagePct != null ? `${r.averagePct}%` : "—"} hint="Best attempt per student" icon={Eye} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="grid content-start gap-6">
          <SectionCard title="Students" description="Opened, quiz attempts and best score" bodyClassName="p-0">
            <StudentTable students={r.students} hasQuiz={!!r.quiz} />
          </SectionCard>
          <div id="questions" className="scroll-mt-20">
            <SectionCard
              title={<span className="flex items-center gap-2"><MessageCircleQuestion className="size-4 text-primary" /> What students asked</span>}
              description="Every question asked about this lecture — a direct view of what's confusing."
              bodyClassName="p-0"
            >
              <QuestionReplies lectureId={lecture.id} questions={r.questions} canReply={!user.impersonator} />
            </SectionCard>
          </div>
        </div>
        <SectionCard title="Most-missed questions" description="First attempts only">
          {missed.length === 0 ? (
            <p className="text-sm text-muted-foreground">No attempts yet.</p>
          ) : (
            <ul className="grid gap-4">
              {missed.map((q) => {
                const p = Math.round((q.correct / q.answered) * 100);
                return (
                  <li key={q.id} className="text-sm">
                    <p className="line-clamp-2">{q.prompt}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
                        <div className={p < 50 ? "h-full bg-destructive" : p < 75 ? "h-full bg-warning" : "h-full bg-success"} style={{ width: `${p}%` }} />
                      </div>
                      <span className="w-20 text-right text-xs text-muted-foreground tabular-nums">{p}% correct</span>
                    </div>
                    {q.topic && <p className="mt-0.5 text-xs text-muted-foreground">{q.topic}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}
