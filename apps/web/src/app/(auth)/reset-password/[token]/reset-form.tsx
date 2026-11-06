"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert } from "@/components/forms/field";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resetPasswordAction } from "@/server/actions/auth";

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, undefined);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  if (state?.ok) {
    return (
      <div className="mt-8 flex flex-col items-center rounded-xl border bg-card p-6 text-center">
        <CheckCircle2 className="size-8 text-success" />
        <p className="mt-3 text-sm">{state.message}</p>
        <Link href="/login" className={buttonVariants({ className: "mt-5" })}>
          Go to sign in
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="mt-8 grid gap-4">
      {state && !state.ok && <FormAlert>{state.error}</FormAlert>}
      <input type="hidden" name="token" value={token} />
      <Field label="New password" htmlFor="password" error={fe?.password} hint="At least 10 characters, including a letter and a number.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required className="h-10" />
      </Field>
      <Field label="Confirm password" htmlFor="confirm" error={fe?.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="h-10" />
      </Field>
      <Button type="submit" size="lg" className="h-10" disabled={pending}>
        {pending && <Loader2 className="animate-spin" />} Update password
      </Button>
    </form>
  );
}
