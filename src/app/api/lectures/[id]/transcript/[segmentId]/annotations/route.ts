import { z } from "zod";
import { annotationSchema } from "@/lib/validation/lecture";
import { apiHandler, ok, parseJson } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { addAnnotation, removeAnnotation } from "@/server/services/transcript";

type P = { id: string; segmentId: string };

export const POST = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const a = await addAnnotation(user, params.id, params.segmentId, await parseJson(req, annotationSchema));
  return ok({ id: a.id, kind: a.kind, label: a.label, comment: a.comment }, { status: 201 });
});

export const DELETE = apiHandler<P>(async ({ req, user, params }) => {
  await getLectureForUser(user, params.id, "review");
  const annotationId = z.uuid().parse(req.nextUrl.searchParams.get("annotationId"));
  await removeAnnotation(params.id, params.segmentId, annotationId);
  return ok({ removed: true });
});
