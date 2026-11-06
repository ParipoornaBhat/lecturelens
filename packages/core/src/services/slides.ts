import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@lecturelens/db";
import { fileAssets, lectureSlideDecks, lectureSlides, lectureTimelineEvents } from "@lecturelens/db/schema";
import type { AuthUser } from "../auth/session";
import { env } from "../env";
import { enqueue } from "../queue";
import { extractPdf, extractPptx } from "../slides/extract";
import { AppError } from "../errors";
import { readFileAsset, sniff, storeFile } from "./files";
import type { Lecture } from "./lectures";
import { sessionMsAt } from "./session-clock";

const PPTX_MIME = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export async function uploadDeck(user: AuthUser, lecture: Lecture, file: { name: string; body: Buffer }) {
  if (["archived"].includes(lecture.status)) throw new AppError("CONFLICT", "Lecture is archived.");
  if (file.body.byteLength > env().MAX_DECK_BYTES) {
    throw new AppError("PAYLOAD_TOO_LARGE", `Slide decks must be under ${Math.round(env().MAX_DECK_BYTES / 1024 / 1024)} MB.`);
  }
  const type = sniff(file.body);
  const lower = file.name.toLowerCase();
  let kind: "pptx" | "pdf";
  if (type === "pdf") kind = "pdf";
  else if (type === "zip" && lower.endsWith(".pptx")) kind = "pptx";
  else if (lower.endsWith(".ppt")) throw new AppError("VALIDATION", "Legacy .ppt files aren't supported â€“ save as .pptx or export to PDF.");
  else throw new AppError("VALIDATION", "Upload a PowerPoint (.pptx) or PDF file.");

  const asset = await storeFile({
    institutionId: user.institutionId,
    lectureSessionId: lecture.id,
    kind: "slide_deck",
    body: file.body,
    contentType: kind === "pdf" ? "application/pdf" : PPTX_MIME,
    originalName: file.name,
    uploadedById: user.id,
    extension: kind,
  });

  const [deck] = await db
    .insert(lectureSlideDecks)
    .values({
      sessionId: lecture.id,
      fileAssetId: asset.id,
      kind,
      title: file.name.replace(/\.(pptx|pdf)$/i, "").slice(0, 200) || "Slides",
      uploadedById: user.id,
    })
    .returning();

  await db.insert(lectureTimelineEvents).values({
    sessionId: lecture.id,
    type: "deck_uploaded",
    atMs: sessionMsAt(lecture),
    payload: { deckId: deck.id, kind },
    createdById: user.id,
  });
  await enqueue("extract-deck", { deckId: deck.id }, { dedupeKey: `deck:${deck.id}`, maxAttempts: 3 });
  return deck;
}

/** Worker job: extract slide text/notes. Idempotent (slides are unique per deck+index). */
export async function extractDeckJob(deckId: string, opts: { finalAttempt: boolean }) {
  const [deck] = await db.select().from(lectureSlideDecks).where(eq(lectureSlideDecks.id, deckId));
  if (!deck || deck.status === "ready") return { skipped: true };
  try {
    const file = deck.fileAssetId ? await readFileAsset(deck.fileAssetId) : null;
    if (!file) throw Object.assign(new Error("Deck file is missing"), { permanent: true });
    const slides = deck.kind === "pptx" ? await extractPptx(file.body) : await extractPdf(file.body);
    await db.transaction(async (tx) => {
      if (slides.length) {
        await tx
          .insert(lectureSlides)
          .values(slides.map((s) => ({ deckId, index: s.index, title: s.title, bodyText: s.bodyText, speakerNotes: s.speakerNotes })))
          .onConflictDoNothing({ target: [lectureSlides.deckId, lectureSlides.index] });
      }
      await tx.update(lectureSlideDecks).set({ status: "ready", slideCount: slides.length, error: null }).where(eq(lectureSlideDecks.id, deckId));
    });
    return { slides: slides.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (opts.finalAttempt || (err as { permanent?: boolean }).permanent) {
      await db.update(lectureSlideDecks).set({ status: "failed", error: message.slice(0, 500) }).where(eq(lectureSlideDecks.id, deckId));
    }
    throw err;
  }
}

export async function listDecks(lectureId: string) {
  const decks = await db
    .select()
    .from(lectureSlideDecks)
    .where(eq(lectureSlideDecks.sessionId, lectureId))
    .orderBy(asc(lectureSlideDecks.createdAt));
  const slides = decks.length
    ? await db
        .select()
        .from(lectureSlides)
        .where(inArray(lectureSlides.deckId, decks.map((d) => d.id)))
        .orderBy(asc(lectureSlides.index))
    : [];
  return decks.map((d) => ({
    id: d.id,
    title: d.title,
    kind: d.kind,
    status: d.status,
    error: d.error,
    slideCount: d.slideCount,
    fileAssetId: d.fileAssetId,
    createdAt: d.createdAt.toISOString(),
    slides: slides
      .filter((s) => s.deckId === d.id)
      .map((s) => ({ id: s.id, index: s.index, title: s.title, bodyText: s.bodyText, speakerNotes: s.speakerNotes })),
  }));
}

export type DeckPayload = Awaited<ReturnType<typeof listDecks>>;

/** Record that a slide was put on screen at `atMs` â€“ used to align slides with the transcript. */
export async function recordSlideChange(user: AuthUser, lecture: Lecture, input: { slideId: string; atMs: number; clientEventId: string }) {
  const [slide] = await db
    .select({ id: lectureSlides.id, index: lectureSlides.index, deckId: lectureSlides.deckId })
    .from(lectureSlides)
    .innerJoin(lectureSlideDecks, eq(lectureSlideDecks.id, lectureSlides.deckId))
    .where(and(eq(lectureSlides.id, input.slideId), eq(lectureSlideDecks.sessionId, lecture.id)));
  if (!slide) throw new AppError("NOT_FOUND", "Slide not found");
  await db
    .insert(lectureTimelineEvents)
    .values({
      sessionId: lecture.id,
      type: "slide_changed",
      atMs: input.atMs,
      slideId: slide.id,
      payload: { deckId: slide.deckId, index: slide.index },
      clientEventId: input.clientEventId,
      createdById: user.id,
    })
    .onConflictDoNothing();
}

export async function deleteDeck(user: AuthUser, lecture: Lecture, deckId: string) {
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture before removing slides.");
  const [deck] = await db.select().from(lectureSlideDecks).where(and(eq(lectureSlideDecks.id, deckId), eq(lectureSlideDecks.sessionId, lecture.id)));
  if (!deck) throw new AppError("NOT_FOUND", "Deck not found");
  await db.delete(lectureSlideDecks).where(eq(lectureSlideDecks.id, deckId));
  if (deck.fileAssetId) await db.update(fileAssets).set({ deletedAt: new Date() }).where(eq(fileAssets.id, deck.fileAssetId));
}
