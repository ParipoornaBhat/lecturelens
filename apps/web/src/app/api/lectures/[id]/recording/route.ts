import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { completeRecordingUpload, RECORDING_LIMITS, storeRecordingPart } from "@/server/services/materials";

/**
 * One-request recording upload (small files). Conversion never runs in the web request: the file is
 * stored as a single piece and the background worker converts and transcribes it, like large uploads.
 */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new AppError("VALIDATION", "Choose an audio or video file.");
  if (file.size > RECORDING_LIMITS.singleRequestBytes) throw new AppError("PAYLOAD_TOO_LARGE", "Large recordings are uploaded in parts. Please try again from the upload box.");
  const uploadId = crypto.randomUUID();
  const stored = await storeRecordingPart(user, lecture, Buffer.from(await file.arrayBuffer()), { uploadId, index: 0, count: 1, totalBytes: file.size });
  const result = await completeRecordingUpload(user, lecture, { uploadId, assetIds: [stored.assetId], totalBytes: file.size, fileName: file.name });
  return ok(result, { status: 202 });
});
