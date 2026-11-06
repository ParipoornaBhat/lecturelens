import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { approveQuestion } from "@/server/services/review";

type P = { id: string; questionId: string };

export const POST = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  await approveQuestion(params.id, params.questionId);
  return ok({ approved: true });
});
