"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { loadRolesAndPermissions, requestMeta, setSessionCookie } from "@/lib/auth/session";
import { homeFor } from "@/lib/permissions";
import { acceptInvitation } from "@/lib/services/invitations";
import type { ActionResult } from "@/server/errors";

const acceptSchema = z.object({
  displayName: z.string().min(2, "Name must be at least 2 characters."),
  password: z.string().min(10, "Password must be at least 10 characters with a letter and a number."),
});

export async function acceptInviteAction(
  token: string,
  _prev: ActionResult | undefined,
  form: FormData,
): Promise<ActionResult> {
  const parsed = acceptSchema.safeParse(Object.fromEntries(form));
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
    result = await acceptInvitation(
      token,
      {
        password: parsed.data.password,
        displayName: parsed.data.displayName,
      },
      meta,
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to accept invitation.";
    return {
      ok: false,
      error: message,
    };
  }

  await setSessionCookie(result.session.token, result.session.expiresAt);

  const { roleKeys, permissions } = await loadRolesAndPermissions(result.userId);
  redirect(homeFor(roleKeys, permissions));
}
