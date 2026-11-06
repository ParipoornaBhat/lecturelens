"use server";

import { revalidatePath } from "next/cache";
import { requireApiUser, assertPermission } from "@/server/authz";
import { approveLecture, returnLecture } from "@/server/services/delivery";

export async function approveLectureAction(lectureId: string, comment?: string) {
  const user = await requireApiUser();
  assertPermission(user, "lectures.approve");
  const result = await approveLecture(user, lectureId, comment);
  revalidatePath("/hod/approvals");
  revalidatePath(`/faculty/lectures/${lectureId}/review`);
  return result;
}

export async function returnLectureAction(lectureId: string, comment: string) {
  const user = await requireApiUser();
  assertPermission(user, "lectures.approve");
  const result = await returnLecture(user, lectureId, comment);
  revalidatePath("/hod/approvals");
  revalidatePath(`/faculty/lectures/${lectureId}/review`);
  return result;
}
