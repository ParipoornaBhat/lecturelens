"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction } from "@/server/actions/auth";

export function LoginForm({ next, urlError }: { next?: string; urlError?: string | null }) {
  const [state, action, pending] = useActionState(loginAction, undefined);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  const googleUrl = next ? `/api/auth/google?next=${encodeURIComponent(next)}` : "/api/auth/google";

  return (
    <div className="mt-6 space-y-6">
      {urlError && <FormAlert>{urlError}</FormAlert>}

      <div>
        <Link
          href={googleUrl}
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
          Sign in with Google
        </Link>
      </div>

      <div className="relative flex items-center justify-center">
        <div className="border-t border-border w-full" />
        <span className="bg-background px-3 text-xs uppercase tracking-wider text-muted-foreground">
          or continue with email
        </span>
        <div className="border-t border-border w-full" />
      </div>

      <form action={action} className="grid gap-4" noValidate>
        {state && !state.ok && <FormAlert>{state.error}</FormAlert>}
        {next && <input type="hidden" name="next" value={next} />}
        <Field label="Email" htmlFor="email" error={fe?.email}>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            autoFocus
            className="h-10"
            aria-invalid={!!fe?.email}
          />
        </Field>
        <Field label="Password" htmlFor="password" error={fe?.password}>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className="h-10"
            aria-invalid={!!fe?.password}
          />
        </Field>
        <div className="-mt-1 flex justify-end">
          <Link href="/forgot-password" className="text-sm text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" size="lg" className="h-10" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          {pending ? "Signing in…" : "Sign in"}
        </Button>

        <div className="mt-2 text-center text-xs text-muted-foreground">
          New college or university?{" "}
          <Link href="/signup" className="font-medium text-primary hover:underline">
            Start 14-day free trial
          </Link>
        </div>
      </form>
    </div>
  );
}
