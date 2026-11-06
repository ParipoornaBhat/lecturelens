"use client";

import { useActionState } from "react";
import { CheckCircle2, Loader2, Send } from "lucide-react";
import { Field, FormAlert } from "@/components/forms/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitContactLeadAction } from "./actions";

export function ContactForm() {
  const [state, action, pending] = useActionState(submitContactLeadAction, undefined);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  if (state?.ok) {
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-8 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-500 text-white">
          <CheckCircle2 className="size-6" />
        </div>
        <h3 className="mt-4 text-lg font-semibold text-foreground">Message Received</h3>
        <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
        <p className="mt-4 text-xs text-muted-foreground">
          Need immediate assistance? Email us directly at{" "}
          <a href="mailto:support@lecturelens.dev" className="text-primary underline">
            support@lecturelens.dev
          </a>
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-4" noValidate>
      {state && !state.ok && <FormAlert>{state.error}</FormAlert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your Full Name" htmlFor="name" error={fe?.name}>
          <Input id="name" name="name" required placeholder="Prof. Sunita Rao" className="h-10" />
        </Field>

        <Field label="Institutional Email" htmlFor="email" error={fe?.email}>
          <Input id="email" name="email" type="email" required placeholder="s.rao@university.edu" className="h-10" />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="College or University Name" htmlFor="college" error={fe?.college}>
          <Input id="college" name="college" placeholder="IIT Bombay / PES University" className="h-10" />
        </Field>

        <Field label="Phone / WhatsApp (Optional)" htmlFor="phone" error={fe?.phone}>
          <Input id="phone" name="phone" placeholder="+91 98765 43210" className="h-10" />
        </Field>
      </div>

      <Field label="How can we help your institution?" htmlFor="message" error={fe?.message}>
        <textarea
          id="message"
          name="message"
          required
          rows={4}
          placeholder="We are interested in setting up LectureLens across 8 classrooms in our Computer Science department..."
          className="w-full rounded-md border border-input bg-card p-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </Field>

      <Button type="submit" size="lg" className="mt-2 h-11 w-full font-semibold shadow-xs" disabled={pending}>
        {pending && <Loader2 className="animate-spin mr-2" />}
        {pending ? "Sending inquiry…" : "Submit Inquiry"} <Send className="ml-1.5 size-4" />
      </Button>
    </form>
  );
}
