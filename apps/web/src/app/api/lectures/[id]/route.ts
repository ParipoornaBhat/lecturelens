import { eq } from "drizzle-orm";
import { db } from "@/db";
import { lectureSessions } from "@/db/schema";
import { audit } from "@/server/audit";
import { apiHandler, ok } from "@/server/api";
import { getLectureForUser } from "@/server/authz";
import { AppError } from "@/server/errors";

/** Delete a lecture (soft delete – captured data is kept until retention cleanup). */
export const DELETE = apiHandler<{ id: string }>(async ({ user, params }) => {
  const lecture = await getLectureForUser(user, params.id, "capture");
  if (lecture.status === "live" || lecture.status === "paused") throw new AppError("CONFLICT", "End the lecture before deleting it.");
  if (lecture.status === "published") throw new AppError("CONFLICT", "Unpublish the lecture first — students can currently see it.");
  if (lecture.status === "processing") throw new AppError("CONFLICT", "Wait for processing to finish before deleting.");
  await db.update(lectureSessions).set({ deletedAt: new Date() }).where(eq(lectureSessions.id, lecture.id));
  await audit({ institutionId: user.institutionId, actorId: user.id, action: "lecture.delete", entityType: "lecture", entityId: lecture.id, metadata: { title: lecture.title } });
  return ok({ deleted: true });
});
