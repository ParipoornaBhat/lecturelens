import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { retryProcessing } from "@/server/services/processing";

/** Retry a failed processing job from the failed step, or retry a specific step. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  const { jobId, stepId } = await parseJson(req, z.object({ jobId: z.uuid(), stepId: z.uuid().optional() }));
  await retryProcessing(user, params.id, jobId, stepId);
  return ok({ retried: true });
});
