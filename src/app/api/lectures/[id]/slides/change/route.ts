import { slideChangeSchema } from "@/lib/validation/lecture";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { recordSlideChange } from "@/server/services/slides";

/** Record which slide went on screen, on the session clock. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  await recordSlideChange(user, lecture, await parseJson(req, slideChangeSchema));
  return ok({ recorded: true });
});
