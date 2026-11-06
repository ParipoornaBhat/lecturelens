import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { lectureClock, transitionLecture } from "@/server/services/lectures";
import { transitionSchema } from "@/lib/validation/lecture";

type P = { id: string };

/** Current lecture status and session clock (used to resume after refresh). */
export const GET = apiHandler<P>(async ({ user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "review");
  return ok(lectureClock(lecture));
});

/** start | pause | resume | end */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "capture");
  const input = await parseJson(req, transitionSchema);
  const updated = await transitionLecture(user, params.id, input);
  return ok(lectureClock(updated));
});
