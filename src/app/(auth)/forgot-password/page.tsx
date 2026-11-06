"use client";

import { ArrowLeft, Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestPasswordResetAction } from "@/server/actions/auth";

export default function ForgotPasswordPage() {
  const [state, action, pending] = useActionState(requestPasswordResetAction, undefined);
  return (
    <div>
      <Link href="/login" className="mb-8 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to sign in
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">We&apos;ll email you a link to choose a new password.</p>
      {state?.ok ? (
        <div className="mt-8 flex flex-col items-center rounded-xl border bg-card p-6 text-center">
          <MailCheck className="size-8 text-success" />
          <p className="mt-3 text-sm">{state.message}</p>
          {process.env.NODE_ENV !== "production" && (
            <p className="mt-2 text-xs text-muted-foreground">Development: the link is printed in the server console.</p>
          )}
        </div>
      ) : (
        <form action={action} className="mt-8 grid gap-4">
          {state && !state.ok && <FormAlert>{state.error}</FormAlert>}
          <Field label="Email" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="email" required autoFocus className="h-10" />
          </Field>
          <Button type="submit" size="lg" className="h-10" disabled={pending}>
            {pending && <Loader2 className="animate-spin" />} Send reset link
          </Button>
        </form>
      )}
    </div>
  );
}
