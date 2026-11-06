import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { saveBackgroundImage } from "@/server/services/board";

/** Upload an image (e.g. a rendered PDF slide) to annotate on a board page. */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof Blob)) throw new AppError("VALIDATION", "Missing image.");
  const asset = await saveBackgroundImage(user, lecture, Buffer.from(await file.arrayBuffer()));
  return ok({ assetId: asset.id }, { status: 201 });
});
