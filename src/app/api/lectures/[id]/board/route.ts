import { boardOpsSchema } from "@/lib/validation/lecture";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { applyBoardOps, getBoard } from "@/server/services/board";

type P = { id: string };

/** Full board state (pages + live strokes/objects) for restore after refresh. */
export const GET = apiHandler<P>(async ({ user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "review");
  return ok({ ...(await getBoard(params.id)), activePageId: lecture.activePageId });
});

/** Batched, idempotent board operations (the client buffers and flushes every ~1.5 s). */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const { ops } = await parseJson(req, boardOpsSchema);
  return ok(await applyBoardOps(user, lecture, ops));
});
