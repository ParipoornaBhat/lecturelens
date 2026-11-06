import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { importRecording } from "@/server/services/materials";

const MAX_RECORDING_BYTES = 300 * 1024 * 1024;

/** Import a recorded lecture (audio or video file); it is split and transcribed in the background. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_RECORDING_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "Recordings can be up to 300 MB.");
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) throw new AppError("VALIDATION", "Choose an audio or video file.");
  const result = await importRecording(user, lecture, Buffer.from(await file.arrayBuffer()), file.name);
  return ok(result, { status: 201 });
});
