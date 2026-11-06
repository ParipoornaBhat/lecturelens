import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { retranscribeLecture } from "@/server/services/transcript";

/** Run speech-to-text again over the lecture's stored audio (replaces placeholder text only). */
export const POST = apiHandler<{ id: string }>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  return ok(await retranscribeLecture(params.id));
});
