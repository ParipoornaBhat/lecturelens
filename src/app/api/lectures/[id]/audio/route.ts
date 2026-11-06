import { env } from "@/lib/env";
import { audioChunkMetaSchema } from "@/lib/validation/lecture";
import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { receiveAudioChunk } from "@/server/services/transcript";

/** Upload one audio chunk (multipart: file + seq/startMs/endMs/mimeType). Idempotent per seq. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > env().MAX_AUDIO_CHUNK_BYTES + 64 * 1024) throw new AppError("PAYLOAD_TOO_LARGE", "Audio chunk is too large.");

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof Blob)) throw new AppError("VALIDATION", "Missing audio file.");
  const meta = audioChunkMetaSchema.parse({
    seq: form.get("seq"),
    startMs: form.get("startMs"),
    endMs: form.get("endMs"),
    mimeType: form.get("mimeType") ?? file.type,
  });
  const { chunk, duplicate } = await receiveAudioChunk(user, lecture, meta, Buffer.from(await file.arrayBuffer()));
  return ok({ id: chunk.id, seq: chunk.seq, status: chunk.status, duplicate }, { status: duplicate ? 200 : 201 });
});
