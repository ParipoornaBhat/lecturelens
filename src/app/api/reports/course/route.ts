import { NextResponse } from "next/server";
import { z } from "zod";
import { apiHandler } from "@/server/api";
import { AppError } from "@/server/errors";
import { courseReport, csv, reportableOfferings } from "@/server/services/analytics";
import { formatDate, formatDuration } from "@/lib/format";

/** Semester report for one course offering as a spreadsheet (CSV), for any date range. */
export const GET = apiHandler(async ({ req, user }) => {
  if (!user.permissions.includes("reports.view") && !user.permissions.includes("analytics.course")) throw new AppError("FORBIDDEN", "No access to reports");
  const sp = req.nextUrl.searchParams;
  const offeringId = z.uuid().parse(sp.get("offering"));
  if (!(await reportableOfferings(user)).some((o) => o.id === offeringId)) throw new AppError("NOT_FOUND", "Course not found");
  const from = new Date(z.iso.date().parse(sp.get("from")));
  const to = new Date(`${z.iso.date().parse(sp.get("to"))}T23:59:59`);
  const r = await courseReport(user.institutionId, offeringId, { from, to });
  const t = r.totals;
  const body = csv([
    [`${r.course.institution} — semester report`],
    ["Course", `${r.course.code} ${r.course.title}`, "Section", r.course.section],
    ["Department", r.course.department ?? "", "Semester", r.course.semester],
    ["Period", `${formatDate(from)} – ${formatDate(to)}`, "Students enrolled", r.enrolled],
    [],
    ["Measure", "Value"],
    ["Lectures recorded", t.lectures],
    ["Teaching hours", (t.teachingMs / 3_600_000).toFixed(1)],
    ["Notes & recaps published", t.notesPublished],
    ["Lectures sent to students", t.sent],
    ["Whiteboard pages captured", t.pages],
    ["Slide pages captured", t.slides],
    ["Quizzes published", t.quizzes],
    ["Quiz attempts", t.attempts],
    ["Average quiz score %", t.avgPct ?? ""],
    ["Average reach % (students opening each lecture)", t.avgReachPct ?? ""],
    ["Returning visits (students who came back)", t.returning],
    ["Questions asked by students", t.asked],
    ["Questions sent to the teacher", t.toTeacher],
    [],
    ["Teaching by faculty", "Lectures", "Hours"],
    ...r.byFaculty.map((f) => [f.name, f.lectures, (f.ms / 3_600_000).toFixed(1)]),
    [],
    ["Lecture log"],
    ["Date", "Title", "Faculty", "Duration", "Notes published", "Sent", "Board pages", "Slides", "Students reached", "Quiz attempts", "Avg score %", "Questions asked", "To teacher"],
    ...r.log.map((l) => [formatDate(l.date), l.title, l.faculty, formatDuration(l.durationMs), l.notes ? "Yes" : "No", l.sent ? "Yes" : "No", l.pages, l.slides, l.reached, l.attempts, l.avgPct ?? "", l.asked, l.toTeacher]),
  ]);
  return new NextResponse("﻿" + body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${r.course.code}-${r.course.section} report ${sp.get("from")} to ${sp.get("to")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
