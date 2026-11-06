"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSession, requestMeta, setSessionCookie } from "@/lib/auth/session";
import { selfServeSignup } from "@/lib/services/signup";
import type { ActionResult } from "@/server/errors";

const signupSchema = z.object({
  collegeName: z.string().min(2, "College name must be at least 2 characters."),
  adminName: z.string().min(2, "Your name must be at least 2 characters."),
  email: z.string().email("Enter a valid email address."),
  password: z.string().min(10, "Password must be at least 10 characters with a letter and a number."),
});

export async function signupAction(_prev: ActionResult | undefined, form: FormData): Promise<ActionResult> {
  const parsed = signupSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: z.flattenError(parsed.error).fieldErrors,
    };
  }

  const meta = await requestMeta();
  let result;
  try {
    result = await selfServeSignup(parsed.data, meta);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create account. Please try again.";
    return {
      ok: false,
      error: message,
    };
  }

  const { token, expiresAt } = await createSession(result.user.id, meta);
  await setSessionCookie(token, expiresAt);

  redirect("/onboarding");
}
