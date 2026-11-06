import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { approveSection } from "@/server/services/review";

type P = { id: string; sectionId: string };

export const POST = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  await approveSection(params.id, params.sectionId);
  return ok({ approved: true });
});
