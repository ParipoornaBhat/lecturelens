import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { regenerateSingleQuestion } from "@/server/services/review";

type P = { id: string; questionId: string };

export const POST = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const result = await regenerateSingleQuestion(params.id, params.questionId);
  return ok(result);
});
