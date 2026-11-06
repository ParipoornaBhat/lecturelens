"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { acceptInviteAction } from "./actions";

export function InviteForm({
  token,
  defaultEmail,
}: {
  token: string;
  defaultEmail: string;
}) {
  const boundAction = acceptInviteAction.bind(null, token);
  const [state, action, pending] = useActionState(boundAction, undefined);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <div className="mt-6 space-y-6">
      {/* Google Sign-in Option */}
      <div>
        <Link
          href={`/api/auth/google?inviteToken=${encodeURIComponent(token)}`}
          className="flex h-10 w-full items-center justify-center gap-2.5 rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground shadow-xs transition hover:bg-muted"
        >
          <svg className="size-4 shrink-0" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          Continue with Google
        </Link>
      </div>

      <div className="relative flex items-center justify-center">
        <div className="border-t border-border w-full" />
        <span className="bg-background px-3 text-xs uppercase tracking-wider text-muted-foreground">
          or set a password
        </span>
        <div className="border-t border-border w-full" />
      </div>

      <form action={action} className="grid gap-4" noValidate>
        {state && !state.ok && <FormAlert>{state.error}</FormAlert>}

        <Field label="Email Address" htmlFor="email">
          <Input id="email" value={defaultEmail} disabled className="h-10 bg-muted/50 cursor-not-allowed opacity-80" />
        </Field>

        <Field label="Your Full Name" htmlFor="displayName" error={fe?.displayName}>
          <Input
            id="displayName"
            name="displayName"
            type="text"
            required
            autoFocus
            className="h-10"
            defaultValue={defaultEmail.split("@")[0]}
            aria-invalid={!!fe?.displayName}
          />
        </Field>

        <Field
          label="Choose Password"
          htmlFor="password"
          hint="At least 10 characters, including letters and numbers"
          error={fe?.password}
        >
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            className="h-10"
            aria-invalid={!!fe?.password}
          />
        </Field>

        <Button type="submit" size="lg" className="mt-2 h-10 w-full font-semibold" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {pending ? "Joining institution…" : "Accept Invitation & Join"}
        </Button>
      </form>
    </div>
  );
}
