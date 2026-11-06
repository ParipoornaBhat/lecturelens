import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { latestJob, startProcessing } from "@/server/services/processing";

type P = { id: string };

export const GET = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  return ok(await latestJob(params.id));
});

/** Start processing: full pipeline, or regenerate only the notes or only the quiz. */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  const { kind } = await parseJson(req, z.object({ kind: z.enum(["end_of_lecture", "notes_only", "quiz_only"]).default("end_of_lecture") }));
  const job = await startProcessing(user, params.id, kind);
  return ok({ jobId: job.id }, { status: 202 });
});
