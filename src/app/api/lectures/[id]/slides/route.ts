import { env } from "@/lib/env";
import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { z } from "zod";
import { deleteDeck, listDecks, uploadDeck } from "@/server/services/slides";

type P = { id: string };

export const GET = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  return ok(await listDecks(params.id));
});

/** Upload a PPTX or PDF slide deck; text + speaker notes are extracted in the background. */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  if (Number(req.headers.get("content-length") ?? 0) > env().MAX_DECK_BYTES + 64 * 1024) {
    throw new AppError("PAYLOAD_TOO_LARGE", "Slide deck is too large.");
  }
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new AppError("VALIDATION", "Choose a .pptx or .pdf file.");
  const deck = await uploadDeck(user, lecture, { name: file.name, body: Buffer.from(await file.arrayBuffer()) });
  return ok({ id: deck.id, status: deck.status }, { status: 201 });
});

/** Remove a slide deck (slide-change history for it is kept in the timeline). */
export const DELETE = apiHandler<P>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  await deleteDeck(user, lecture, z.uuid().parse(req.nextUrl.searchParams.get("deckId")));
  return ok({ deleted: true });
});
