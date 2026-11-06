import { z } from "zod";
import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { getBoardAt } from "@/server/services/board";

/** Board as it looked at `?atMs=` on the session clock (timeline navigation). */
export const GET = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const atMs = z.coerce.number().int().min(0).parse(req.nextUrl.searchParams.get("atMs"));
  return ok(await getBoardAt(params.id, atMs));
});
