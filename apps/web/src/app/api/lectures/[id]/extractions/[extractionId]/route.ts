import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { describeExtraction } from "@/server/services/review";

/** Faculty correction/description of whiteboard content (uncertain handwriting is never guessed). */
export const PATCH = apiHandler<{ id: string; extractionId: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const { content } = await parseJson(req, z.object({ content: z.string().trim().min(1).max(5000) }));
  await describeExtraction(params.id, params.extractionId, content, user);
  return ok({ saved: true });
});
