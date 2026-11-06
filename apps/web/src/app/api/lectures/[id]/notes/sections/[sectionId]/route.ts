import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser, getStaffMembership } from "@/server/authz";
import { AppError } from "@/server/errors";
import { updateSection } from "@/server/services/review";

export const PATCH = apiHandler<{ id: string; sectionId: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "review");
  if (lecture.facultyId !== user.id) {
    const m = await getStaffMembership(user.id, lecture.offeringId);
    if (m?.role === "ta" && !m.canReviewNotes) throw new AppError("FORBIDDEN", "You can't edit notes for this course.");
  }
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before editing what students see.");
  const input = await parseJson(req, z.object({ heading: z.string().trim().min(1).max(200), body: z.string().max(50_000) }));
  const s = await updateSection(user, params.id, params.sectionId, input);
  return ok({ id: s.id, updatedAt: s.updatedAt.toISOString() });
});
