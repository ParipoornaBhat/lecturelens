import { browserSegmentsSchema } from "@/lib/validation/lecture";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { addBrowserSegments } from "@/server/services/transcript";

/** Segments recognised by the browser's speech API (fallback mode; labelled as such everywhere). */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  return ok(await addBrowserSegments(lecture, await parseJson(req, browserSegmentsSchema)));
});
