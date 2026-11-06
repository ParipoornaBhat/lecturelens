import { z } from "zod";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { aidSchema, deleteAid, saveAid } from "@/server/services/review";

type P = { id: string };

async function editable(user: Parameters<typeof getLectureForUser>[0], id: string) {
  const lecture = await getLectureForUser(user, id, "review");
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before editing what students see.");
}

/** Create or update a flashcard / glossary term. */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  await editable(user, params.id);
  return ok(await saveAid(params.id, await parseJson(req, aidSchema)));
});

export const DELETE = apiHandler<P>(async ({ req, user, params }) => {
  await editable(user, params.id);
  const kind = z.enum(["flashcard", "glossary"]).parse(req.nextUrl.searchParams.get("kind"));
  await deleteAid(params.id, kind, z.uuid().parse(req.nextUrl.searchParams.get("itemId")));
  return ok({ deleted: true });
});
