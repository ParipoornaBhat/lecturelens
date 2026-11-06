import { z } from "zod";
import { bookmarkSchema } from "@/lib/validation/lecture";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { addBookmark, deleteBookmark, listBookmarks } from "@/server/services/transcript";

type P = { id: string };

export const GET = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  return ok(await listBookmarks(params.id));
});

/** Mark an important moment on the session clock. Idempotent per clientId. */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "review");
  return ok(await addBookmark(user, lecture, await parseJson(req, bookmarkSchema)), { status: 201 });
});

export const DELETE = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  await deleteBookmark(params.id, z.uuid().parse(req.nextUrl.searchParams.get("bookmarkId")));
  return ok({ removed: true });
});
