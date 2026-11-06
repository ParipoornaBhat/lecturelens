"use server";

import { requireApiUser, getLectureForUser, assertPermission } from "@/server/authz";
import {
  getReviewGateStatus,
  submitForApproval,
  publishAndSend,
} from "@/server/services/delivery";

export async function submitForApprovalAction(lectureId: string) {
  const user = await requireApiUser();
  await getLectureForUser(user, lectureId, "review");
  return submitForApproval(user, lectureId);
}

export async function sendLectureAction(
  lectureId: string,
  opts: { includeQuiz: boolean }
) {
  const user = await requireApiUser();
  assertPermission(user, "content.publish");
  await getLectureForUser(user, lectureId, "review");
  return publishAndSend(user, lectureId, opts);
}

export async function getReviewGateStatusAction(lectureId: string) {
  const user = await requireApiUser();
  await getLectureForUser(user, lectureId, "review");
  return getReviewGateStatus(lectureId);
}
