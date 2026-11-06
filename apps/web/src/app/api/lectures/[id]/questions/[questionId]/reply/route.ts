import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { replyToQuestion } from "@/server/services/analytics";

export const POST = apiHandler<{ id: string; questionId: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const { reply } = await parseJson(req, z.object({ reply: z.string().trim().min(1).max(5000) }));
  await replyToQuestion(user, params.id, params.questionId, reply);
  return ok({ sent: true });
});
