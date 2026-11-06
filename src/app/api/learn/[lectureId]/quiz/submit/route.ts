import { z } from "zod";
import { ok } from "@/server/api";
import { learnHandler } from "@/server/learn-api";
import { submitQuiz } from "@/server/services/learning";

const schema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.uuid(),
        optionId: z.uuid().optional(),
        optionIds: z.array(z.uuid()).max(10).optional(),
        text: z.string().max(4000).optional(),
      }),
    )
    .max(100),
});

export const POST = learnHandler(async ({ req, access }) => {
  const { answers } = schema.parse(await req.json());
  return ok(await submitQuiz(access, answers));
});
