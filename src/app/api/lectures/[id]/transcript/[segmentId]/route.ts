import { correctSegmentSchema } from "@/lib/validation/lecture";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { correctSegment, segmentRevisions } from "@/server/services/transcript";

type P = { id: string; segmentId: string };

/** Revision history for one segment. */
export const GET = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const revs = await segmentRevisions(params.id, params.segmentId);
  return ok(revs.map((r) => ({ id: r.id, previousText: r.previousText, newText: r.newText, createdAt: r.createdAt.toISOString() })));
});

/** Correct or revert a segment. The raw transcript is preserved. */
export const PATCH = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const seg = await correctSegment(user, params.id, params.segmentId, await parseJson(req, correctSegmentSchema));
  return ok({ id: seg.id, correctedText: seg.correctedText, status: seg.status, updatedAt: seg.updatedAt.toISOString() });
});
