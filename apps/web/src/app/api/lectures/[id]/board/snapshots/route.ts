import { z } from "zod";
import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { latestSnapshots, saveSnapshot } from "@/server/services/board";

type P = { id: string };

const metaSchema = z.object({
  pageId: z.uuid(),
  atMs: z.coerce.number().int().min(0),
  width: z.coerce.number().int().min(1).max(8000),
  height: z.coerce.number().int().min(1).max(8000),
  elementCount: z.coerce.number().int().min(0),
  reason: z.string().max(40).default("periodic"),
});

export const GET = apiHandler<P>(async ({ user, params }) => {
  await getLectureForUser(user, params.id, "review");
  return ok(await latestSnapshots(params.id));
});

/** Rendered page image, saved periodically and on page switch. */
export const POST = apiHandler<P>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof Blob)) throw new AppError("VALIDATION", "Missing image.");
  const meta = metaSchema.parse(Object.fromEntries([...form.entries()].filter(([k]) => k !== "file")));
  const snap = await saveSnapshot(user, lecture, { ...meta, png: Buffer.from(await file.arrayBuffer()) });
  return ok({ id: snap.id, fileAssetId: snap.fileAssetId }, { status: 201 });
});
