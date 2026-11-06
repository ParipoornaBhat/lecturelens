import { z } from "zod";

/** Shared (client + server) request schemas for the lecture capture API. */

export const uuid = z.uuid();
const ms = z.number().int().min(0).max(24 * 60 * 60 * 1000);
const color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/);

export const LECTURE_LANGUAGES = { en: "English", "kn-en": "Kannada + English (mixed)", kn: "Kannada", hi: "Hindi" } as const;
const language = z.enum(["en", "kn-en", "kn", "hi"]);

export const createLectureSchema = z.object({
  language: language.default("en"),
  offeringId: z.uuid({ message: "Choose a course" }),
  unitId: z.uuid().optional().or(z.literal("")).transform((v) => v || undefined),
  subjectId: z.uuid().optional().or(z.literal("")).transform((v) => v || undefined),
  title: z.string().trim().min(3, "Give the lecture a title (3+ characters)").max(200),
  topic: z.string().trim().max(300).optional(),
  objectives: z.array(z.string().trim().min(1).max(300)).max(15).default([]),
  scheduledAt: z.iso.datetime({ local: true }).optional().or(z.literal("")).transform((v) => v || undefined),
});

export const updateLectureMetaSchema = z.object({
  language: language.optional(),
  title: z.string().trim().min(3).max(200).optional(),
  topic: z.string().trim().max(300).nullable().optional(),
  unitId: z.uuid().nullable().optional(),
  objectives: z.array(z.string().trim().min(1).max(300)).max(15).optional(),
});

export const transitionSchema = z.object({
  action: z.enum(["start", "pause", "resume", "end"]),
  consentConfirmed: z.boolean().optional(),
  clientEventId: z.string().min(8).max(64),
});

export const audioChunkMetaSchema = z.object({
  seq: z.coerce.number().int().min(0).max(100_000),
  startMs: z.coerce.number().int().min(0),
  endMs: z.coerce.number().int().min(0),
  mimeType: z.string().regex(/^audio\/(webm|ogg|mp4|wav|mpeg)(;.*)?$/),
});

export const browserSegmentsSchema = z.object({
  segments: z
    .array(
      z.object({
        clientId: z.string().min(8).max(64),
        startMs: ms,
        endMs: ms,
        text: z.string().trim().min(1).max(4000),
        confidence: z.number().min(0).max(1).nullable().optional(),
      }),
    )
    .min(1)
    .max(50),
});

export const correctSegmentSchema = z.union([
  z.object({ action: z.literal("correct"), text: z.string().trim().min(1).max(4000) }),
  z.object({ action: z.literal("revert") }),
]);

export const annotationSchema = z.object({
  kind: z.enum(["important", "definition", "example", "exam", "comment", "tag"]),
  label: z.string().trim().max(80).optional(),
  comment: z.string().trim().max(2000).optional(),
  selectionStart: z.number().int().min(0).optional(),
  selectionEnd: z.number().int().min(0).optional(),
});

export const bookmarkSchema = z.object({
  clientId: z.string().min(8).max(64),
  atMs: ms,
  label: z.string().trim().min(1).max(120),
  note: z.string().trim().max(2000).optional(),
  kind: z.enum(["important", "definition", "example", "exam", "comment", "tag"]).default("important"),
});

/* ------------------------------- Whiteboard ops ------------------------------- */

export const pageSchema = z.object({
  id: z.uuid(),
  position: z.number().int().min(0).max(500),
  title: z.string().max(120).nullable().optional(),
  background: z.enum(["plain", "grid", "dots", "lines"]),
  backgroundAssetId: z.uuid().nullable().optional(),
  sourceSlideId: z.uuid().nullable().optional(),
  createdAtMs: ms,
  deletedAtMs: ms.nullable().optional(),
});

export const strokeSchema = z.object({
  id: z.uuid(),
  pageId: z.uuid(),
  tool: z.enum(["pen", "highlighter"]),
  color,
  width: z.number().min(0.5).max(80),
  opacity: z.number().min(0.05).max(1),
  points: z.array(z.tuple([z.number(), z.number(), z.number().min(0).max(1), ms])).min(1).max(8000),
  inputType: z.enum(["pen", "touch", "mouse"]).nullable().optional(),
  startedAtMs: ms,
  endedAtMs: ms,
  deletedAtMs: ms.nullable(),
  version: z.number().int().min(1),
});

export const objectSchema = z.object({
  id: z.uuid(),
  pageId: z.uuid(),
  type: z.enum(["text", "line", "arrow", "rect", "ellipse", "connector", "image"]),
  geometry: z.object({
    x: z.number(),
    y: z.number(),
    w: z.number(),
    h: z.number(),
    x2: z.number().optional(),
    y2: z.number().optional(),
    startBinding: z.uuid().nullable().optional(),
    endBinding: z.uuid().nullable().optional(),
  }),
  style: z.object({
    stroke: color,
    fill: color.nullable().optional(),
    strokeWidth: z.number().min(0.5).max(40),
    fontSize: z.number().min(8).max(200).optional(),
    dash: z.boolean().optional(),
  }),
  text: z.string().max(5000).nullable().optional(),
  assetId: z.uuid().nullable().optional(),
  createdAtMs: ms,
  modifiedAtMs: ms,
  deletedAtMs: ms.nullable(),
  version: z.number().int().min(1),
});

export const boardOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("page.upsert"), opId: z.string(), page: pageSchema }),
  z.object({ op: z.literal("page.activate"), opId: z.string(), pageId: z.uuid(), atMs: ms }),
  z.object({ op: z.literal("page.clear"), opId: z.string(), pageId: z.uuid(), atMs: ms }),
  z.object({ op: z.literal("stroke.upsert"), opId: z.string(), stroke: strokeSchema }),
  z.object({ op: z.literal("object.upsert"), opId: z.string(), object: objectSchema }),
]);

export const boardOpsSchema = z.object({ ops: z.array(boardOpSchema).min(1).max(400) });

export type BoardOp = z.infer<typeof boardOpSchema>;
export type BoardPageInput = z.infer<typeof pageSchema>;
export type StrokeInput = z.infer<typeof strokeSchema>;
export type ObjectInput = z.infer<typeof objectSchema>;

export const slideChangeSchema = z.object({
  slideId: z.uuid(),
  atMs: ms,
  clientEventId: z.string().min(8).max(64),
});
