import type { AuthUser } from "@/lib/auth/session";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser, getStaffMembership } from "@/server/authz";
import { AppError } from "@/server/errors";
import { deleteQuestion, questionEditSchema, updateQuestion } from "@/server/services/review";

type P = { id: string; questionId: string };

async function guard(user: AuthUser, id: string) {
  const lecture = await getLectureForUser(user, id, "review");
  if (lecture.facultyId !== user.id) {
    const m = await getStaffMembership(user.id, lecture.offeringId);
    if (m?.role === "ta" && !m.canReviewQuizzes) throw new AppError("FORBIDDEN", "You can't edit quizzes for this course.");
  }
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before editing the quiz.");
}

export const PATCH = apiHandler<P>(async ({ req, user, params }) => {
  await guard(user, params.id);
  return ok(await updateQuestion(params.id, params.questionId, await parseJson(req, questionEditSchema)));
});

export const DELETE = apiHandler<P>(async ({ user, params }) => {
  await guard(user, params.id);
  await deleteQuestion(params.id, params.questionId);
  return ok({ deleted: true });
});
