import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { RECORDING_LIMITS, storeRecordingPart } from "@/server/services/materials";

/** Upload one piece of a large recording (sent in pieces so each request fits the host's body limit). */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) throw new AppError("VALIDATION", "Missing recording piece.");
  if (file.size > RECORDING_LIMITS.maxPartBytes) throw new AppError("PAYLOAD_TOO_LARGE", "That piece is too large.");
  const meta = {
    uploadId: String(form.get("uploadId") ?? ""),
    index: Number(form.get("index")),
    count: Number(form.get("count")),
    totalBytes: Number(form.get("totalBytes")),
  };
  const result = await storeRecordingPart(user, lecture, Buffer.from(await file.arrayBuffer()), meta);
  return ok(result, { status: 201 });
});
