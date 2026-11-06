"use client";

import { cn } from "cn";
import { CheckCircle2, Loader2, Reply, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/api";
import { formatDateTime } from "@/lib/format";
import type { LectureResults } from "@/server/services/analytics";

export function StudentTable({ students, hasQuiz }: { students: LectureResults["students"]; hasQuiz: boolean }) {
  const [filter, setFilter] = useState<"all" | "not_opened" | "not_attempted">("all");
  const shown = students.filter((s) => (filter === "all" ? true : filter === "not_opened" ? !s.opened : s.attempts === 0));
  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b px-5 py-2.5">
        {([["all", `All (${students.length})`], ["not_opened", `Not opened (${students.filter((s) => !s.opened).length})`], ...(hasQuiz ? [["not_attempted", `Not attempted (${students.filter((s) => !s.attempts).length})`]] : [])] as [typeof filter, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} className={cn("rounded-full border px-3 py-1 text-xs", filter === k ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")}>{label}</button>
        ))}
      </div>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-surface text-xs text-muted-foreground">
            <tr>
              <th className="px-5 py-2 text-left font-medium">Student</th>
              <th className="px-3 py-2 text-left font-medium">Opened</th>
              {hasQuiz && <th className="px-3 py-2 text-right font-medium">Attempts</th>}
              {hasQuiz && <th className="px-5 py-2 text-right font-medium">Best</th>}
            </tr>
          </thead>
          <tbody className="divide-y">
            {shown.map((s) => (
              <tr key={s.id}>
                <td className="px-5 py-2"><p className="font-medium">{s.name ?? s.email}</p><p className="text-xs text-muted-foreground">{s.usn ?? s.email}</p></td>
                <td className="px-3 py-2 text-xs">{s.opened ? <span className="text-success">{s.visits} visit{s.visits === 1 ? "" : "s"}{s.returning ? " · returning" : ""}</span> : <span className="text-muted-foreground">Not yet</span>}</td>
                {hasQuiz && <td className="px-3 py-2 text-right tabular-nums">{s.attempts || <span className="text-muted-foreground">—</span>}</td>}
                {hasQuiz && <td className="px-5 py-2 text-right font-medium tabular-nums">{s.bestScore != null ? `${s.bestScore}/${s.maxScore}` : <span className="font-normal text-muted-foreground">—</span>}</td>}
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={4} className="px-5 py-8 text-center text-muted-foreground">Nobody here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function QuestionReplies({ lectureId, questions, canReply }: { lectureId: string; questions: LectureResults["questions"]; canReply: boolean }) {
  if (!questions.length) return <p className="px-5 py-8 text-center text-sm text-muted-foreground">No questions yet.</p>;
  return (
    <ul className="divide-y">
      {questions.map((q) => <QuestionRow key={q.id} lectureId={lectureId} q={q} canReply={canReply} />)}
    </ul>
  );
}

function QuestionRow({ lectureId, q, canReply }: { lectureId: string; q: LectureResults["questions"][number]; canReply: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <li className="px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{q.student ?? "Student"}</span>
        {q.usn && <span>{q.usn}</span>}
        <span>· {formatDateTime(q.createdAt)}</span>
        {q.sentToTeacher && !q.teacherReply && <span className="rounded-md bg-warning/20 px-1.5 py-0.5 font-medium text-warning-foreground dark:text-warning">Asked you</span>}
        {q.teacherReply && <span className="flex items-center gap-1 rounded-md bg-success/12 px-1.5 py-0.5 font-medium text-success"><CheckCircle2 className="size-3" /> Replied</span>}
      </div>
      <p className="mt-1.5 font-medium">{q.question}</p>
      {q.answer && <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">Answer shown from the lecture</summary><p className="mt-1 whitespace-pre-line">{q.answer}</p></details>}
      {q.teacherReply && <p className="mt-2 rounded-lg bg-muted px-3 py-2"><span className="font-medium">You:</span> {q.teacherReply}</p>}
      {canReply && !q.teacherReply && (
        open ? (
          <div className="mt-2 grid gap-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Your reply is emailed to the student" autoFocus />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button
                size="sm"
                disabled={!text.trim() || busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api(`/api/lectures/${lectureId}/questions/${q.id}/reply`, { method: "POST", json: { reply: text } });
                    toast.success("Reply sent");
                    router.refresh();
                  } catch (err) {
                    toast.error((err as Error).message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? <Loader2 className="animate-spin" /> : <Send />} Send reply
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="mt-2" onClick={() => setOpen(true)}><Reply /> Reply</Button>
        )
      )}
    </li>
  );
}
