"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { Field, FormAlert } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signupAction } from "./actions";

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, undefined);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={action} className="mt-8 grid gap-4" noValidate>
      {state && !state.ok && <FormAlert>{state.error}</FormAlert>}

      <Field label="College or Institution Name" htmlFor="collegeName" error={fe?.collegeName}>
        <Input
          id="collegeName"
          name="collegeName"
          type="text"
          placeholder="e.g. National Institute of Technology"
          required
          autoFocus
          className="h-10"
          aria-invalid={!!fe?.collegeName}
        />
      </Field>

      <Field label="Your Full Name" htmlFor="adminName" error={fe?.adminName}>
        <Input
          id="adminName"
          name="adminName"
          type="text"
          placeholder="Dr. Rajesh Kumar"
          required
          className="h-10"
          aria-invalid={!!fe?.adminName}
        />
      </Field>

      <Field label="Institutional or Work Email" htmlFor="email" error={fe?.email}>
        <Input
          id="email"
          name="email"
          type="email"
          placeholder="dean@college.edu"
          autoComplete="email"
          required
          className="h-10"
          aria-invalid={!!fe?.email}
        />
      </Field>

      <Field
        label="Password"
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
        {pending ? "Creating institution…" : "Start 14-Day Free Pro Trial"}
      </Button>

      <div className="mt-4 text-center text-xs text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </div>
    </form>
  );
}
