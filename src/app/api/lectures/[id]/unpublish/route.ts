import { apiHandler, ok } from "@/server/api";
import { assertPermission, getLectureForUser } from "@/server/authz";
import { unpublishLecture } from "@/server/services/delivery";

export const POST = apiHandler<{ id: string }>(async ({ user, params }) => {
  assertPermission(user, "content.publish");
  await getLectureForUser(user, params.id, "capture");
  await unpublishLecture(user, params.id);
  return ok({ unpublished: true });
});
