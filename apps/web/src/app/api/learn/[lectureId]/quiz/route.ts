import { ok } from "@/server/api";
import { learnHandler } from "@/server/learn-api";
import { getQuizForStudent } from "@/server/services/learning";

/** Quiz questions for taking – answers, rubrics and explanations are never included. */
export const GET = learnHandler(async ({ access }) => ok(await getQuizForStudent(access)));
