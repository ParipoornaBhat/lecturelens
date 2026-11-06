import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { approveExtraction } from "@/server/services/review";

type P = { id: string; extractionId: string };

export const POST = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  await approveExtraction(params.id, params.extractionId);
  return ok({ approved: true });
});
