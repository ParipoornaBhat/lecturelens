import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { completeRecordingUpload, RECORDING_LIMITS } from "@/server/services/materials";

const body = z.object({
  uploadId: z.string().uuid(),
  assetIds: z.array(z.string().uuid()).min(1).max(RECORDING_LIMITS.maxParts),
  totalBytes: z.number().int().positive().max(RECORDING_LIMITS.maxBytes),
  fileName: z.string().max(300),
});

/** Finish a piecewise upload: checks every piece, then the worker joins and converts the recording. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const input = await parseJson(req, body);
  return ok(await completeRecordingUpload(user, lecture, input), { status: 202 });
});
