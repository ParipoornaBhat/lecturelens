import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { getTimeline } from "@/server/services/timeline";

export const GET = apiHandler<{ id: string }>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  return ok(await getTimeline(params.id));
});
