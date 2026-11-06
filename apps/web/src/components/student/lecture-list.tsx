import { cn } from "cn";
import { CheckCircle2, ChevronRight, CircleDot } from "lucide-react";
import Link from "next/link";
import { formatDate, formatDuration } from "@/lib/format";

type Row = {
  id: string;
  title: string;
  topic: string | null;
  date: string | null;
  durationMs: number;
  code: string;
  courseTitle: string;
  viewed: boolean;
  quiz: { required: boolean; attempted: boolean; best: number | null; total: number } | null;
};

export function StudentLectureList({ rows, showCourse = true }: { rows: Row[]; showCourse?: boolean }) {
  return (
    <ul className="divide-y">
      {rows.map((l) => (
        <li key={l.id}>
          <Link href={`/student/lectures/${l.id}`} className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-muted/50">
            <span className={cn("size-2 shrink-0 rounded-full", l.viewed ? "bg-transparent" : "bg-primary")} aria-label={l.viewed ? undefined : "New"} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{l.title}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {showCourse && `${l.code} · `}
                {formatDate(l.date)} · {formatDuration(l.durationMs)}
              </p>
            </div>
            {l.quiz && (
              <span
                className={cn(
                  "hidden items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium sm:flex",
                  l.quiz.attempted ? "bg-success/12 text-success" : l.quiz.required ? "bg-recording/10 text-recording" : "bg-muted text-muted-foreground",
                )}
              >
                {l.quiz.attempted ? <CheckCircle2 className="size-3" /> : <CircleDot className="size-3" />}
                {l.quiz.attempted ? `Quiz ${l.quiz.best ?? 0}/${l.quiz.total}` : l.quiz.required ? "Quiz required" : "Quiz"}
              </span>
            )}
            <ChevronRight className="size-4 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
