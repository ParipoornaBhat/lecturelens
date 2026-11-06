import { z } from "zod";
import { ok } from "@/server/api";
import { learnHandler } from "@/server/learn-api";
import { askTeacher } from "@/server/services/learning";

/** "Still stuck? Ask the teacher" – emails the question to the lecture's teacher. */
export const POST = learnHandler(async ({ req, access }) => {
  const input = z.object({ question: z.string().trim().min(3).max(2000), questionId: z.uuid().optional() }).parse(await req.json());
  return ok(await askTeacher(access, input));
});
