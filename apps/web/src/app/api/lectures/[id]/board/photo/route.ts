import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { addBoardPhoto } from "@/server/services/materials";

/** Upload photos of a physical blackboard / whiteboard (multipart, one or more "file" fields). */
export const POST = apiHandler<{ id: string }>(async ({ req, user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  if (Number(req.headers.get("content-length") ?? 0) > 10 * 15 * 1024 * 1024) throw new AppError("PAYLOAD_TOO_LARGE", "Upload at most 10 photos at a time.");
  const files = (await req.formData()).getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) throw new AppError("VALIDATION", "Choose one or more photos.");
  const pages = [];
  for (const f of files.slice(0, 10)) pages.push(await addBoardPhoto(user, lecture, Buffer.from(await f.arrayBuffer())));
  return ok({ pages }, { status: 201 });
});
