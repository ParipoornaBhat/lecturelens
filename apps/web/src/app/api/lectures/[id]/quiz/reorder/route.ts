import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { reorderQuestions } from "@/server/services/review";

type P = { id: string };

export const POST = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const { questionIds } = await parseJson(req, z.object({ questionIds: z.array(z.uuid()) }));
  await reorderQuestions(params.id, questionIds);
  return ok({ reordered: true });
});
