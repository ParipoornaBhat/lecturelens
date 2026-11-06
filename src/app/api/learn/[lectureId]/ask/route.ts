import { z } from "zod";
import { ok } from "@/server/api";
import { learnHandler } from "@/server/learn-api";
import { askLecture } from "@/server/services/learning";

/** Ask a question about the lecture; answered only from what was taught. */
export const POST = learnHandler(async ({ req, access }) => {
  const { question } = z.object({ question: z.string().trim().min(3).max(1000) }).parse(await req.json());
  return ok(await askLecture(access, question));
});
