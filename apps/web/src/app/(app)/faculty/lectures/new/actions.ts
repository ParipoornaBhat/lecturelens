"use server";

import { z } from "zod";
import { createLectureSchema } from "@/lib/validation/lecture";
import { requireApiUser } from "@/server/authz";
import { AppError } from "@/server/errors";
import { createLecture } from "@/server/services/lectures";

export async function createLectureForUploadAction(data: {
  offeringId: string;
  title: string;
  topic?: string;
  language?: string;
  unitId?: string;
  objectives?: string;
  scheduledAt?: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string; fieldErrors?: Record<string, string[]> }> {
  const user = await requireApiUser();
  if (user.impersonator) {
    return { ok: false, error: "Changes are disabled while viewing as another user." };
  }

  const parsed = createLectureSchema.safeParse({
    ...data,
    objectives: String(data.objectives ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please check the required fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    };
  }

  try {
    const lecture = await createLecture(user, parsed.data);
    return { ok: true, id: lecture.id };
  } catch (err) {
    if (err instanceof AppError) {
      return { ok: false, error: err.message };
    }
    return { ok: false, error: "Failed to set up lecture. Please try again." };
  }
}
