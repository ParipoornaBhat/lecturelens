import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { updateLectureMeta } from "@/server/services/lectures";
import { updateLectureMetaSchema } from "@/lib/validation/lecture";

/** Auto-saved lecture metadata (title, topic, unit, objectives). */
export const PATCH = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const input = await parseJson(req, updateLectureMetaSchema);
  const row = await updateLectureMeta(user, lecture, input);
  return ok({ title: row.title, topic: row.topic, unitId: row.unitId, objectives: row.objectives, updatedAt: row.updatedAt.toISOString() });
});
