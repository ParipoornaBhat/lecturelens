"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createLectureSchema } from "@/lib/validation/lecture";
import { requireApiUser } from "../authz";
import { AppError, type ActionResult } from "../errors";
import { createLecture } from "../services/lectures";

export async function createLectureAction(_p: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const user = await requireApiUser();
  if (user.impersonator) return { ok: false, error: "Changes are disabled while viewing as another user." };
  const raw = Object.fromEntries(form);
  const parsed = createLectureSchema.safeParse({
    ...raw,
    objectives: String(raw.objectives ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
  });
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  let id: string;
  try {
    id = (await createLecture(user, parsed.data)).id;
  } catch (err) {
    if (err instanceof AppError) return { ok: false, error: err.message };
    throw err;
  }
  redirect(form.get("intent") === "schedule" ? `/faculty/lectures` : `/faculty/lectures/${id}/live`);
}
