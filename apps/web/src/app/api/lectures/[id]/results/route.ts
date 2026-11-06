import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { csv, lectureResults } from "@/server/services/analytics";

/** Quiz results per student, including who has not attempted, as a spreadsheet (CSV). */
export const GET = apiHandler<{ id: string }>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const r = await lectureResults(params.id);
  const body = csv([
    ["Student", "USN", "Email", "Opened", "Visits", "Returning", "Quiz attempts", "Best score", "Max score", "Score %", "Status"],
    ...r.students.map((s) => [
      s.name,
      s.usn,
      s.email,
      s.opened ? "Yes" : "No",
      s.visits,
      s.returning ? "Yes" : "No",
      s.attempts,
      s.bestScore,
      s.maxScore,
      s.bestScore != null && s.maxScore ? Math.round((s.bestScore / s.maxScore) * 100) : "",
      s.attempts ? "Attempted" : "Not attempted",
    ]),
    [],
    ["Class average %", r.averagePct ?? ""],
    ["Attempted", `${r.attempted} of ${r.enrolled}`],
  ]);
  const name = r.lecture.title.replace(/[^\w\- ]+/g, "").slice(0, 60) || "lecture";
  return new NextResponse("﻿" + body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name} - results.csv"`, "Cache-Control": "no-store" },
  });
});
