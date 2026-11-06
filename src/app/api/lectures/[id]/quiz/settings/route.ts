import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { quizSettingsSchema, updateQuizSettings } from "@/server/services/review";

export const PATCH = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  const input = await parseJson(req, quizSettingsSchema.extend({ quizId: z.uuid() }));
  await updateQuizSettings(params.id, input.quizId, input);
  return ok({ saved: true });
});
