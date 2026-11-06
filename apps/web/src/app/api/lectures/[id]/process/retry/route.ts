import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { retryProcessing } from "@/server/services/processing";

/** Retry a failed processing job from the failed step (completed steps aren't repeated). */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  const { jobId } = await parseJson(req, z.object({ jobId: z.uuid() }));
  await retryProcessing(user, params.id, jobId);
  return ok({ retried: true });
});
