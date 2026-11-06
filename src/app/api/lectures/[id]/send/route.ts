import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { assertPermission, getLectureForUser } from "@/server/authz";
import { publishAndSend } from "@/server/services/delivery";

/** One click: approve, publish and email the whole class a personal link. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  assertPermission(user, "content.publish");
  await getLectureForUser(user, params.id, "capture");
  const { includeQuiz } = await parseJson(req, z.object({ includeQuiz: z.boolean().default(true) }));
  return ok(await publishAndSend(user, params.id, { includeQuiz }));
});
