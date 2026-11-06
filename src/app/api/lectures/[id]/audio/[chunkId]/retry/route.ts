import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { retryChunkTranscription } from "@/server/services/transcript";

/** Retry transcription of a failed chunk (does not touch completed chunks). */
export const POST = apiHandler<{ id: string; chunkId: string }>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  const chunk = await retryChunkTranscription(params.id, params.chunkId);
  return ok({ id: chunk.id, status: chunk.status });
});
