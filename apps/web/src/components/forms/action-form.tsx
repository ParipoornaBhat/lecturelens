"use client";

import { cn } from "cn";
import { Loader2 } from "lucide-react";
import { createContext, use, useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/server/errors";
import { FormAlert } from "./field";

type Action = (prev: ActionResult | undefined, form: FormData) => Promise<ActionResult>;

const FieldErrorsContext = createContext<Record<string, string[] | undefined> | undefined>(undefined);
const PendingContext = createContext(false);

/** Returns the current field error for `name` inside an <ActionForm>. */
export function useFieldError(name: string) {
  return use(FieldErrorsContext)?.[name];
}

/**
 * Form bound to a Server Action returning ActionResult: shows inline errors, toasts success,
 * resets on success and calls `onSuccess` (e.g. to close a dialog).
 */
export function ActionForm({
  action,
  children,
  className,
  onSuccess,
  resetOnSuccess = true,
}: {
  action: Action;
  children: React.ReactNode;
  className?: string;
  onSuccess?: (result: ActionResult) => void;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);
  const handled = useRef<ActionResult | undefined>(undefined);

  useEffect(() => {
    if (!state || handled.current === state) return;
    handled.current = state;
    if (state.ok) {
      if (state.message) toast.success(state.message);
      if (resetOnSuccess) ref.current?.reset();
      onSuccess?.(state);
    }
  }, [state, onSuccess, resetOnSuccess]);

  return (
    <form ref={ref} action={formAction} className={cn("grid gap-4", className)} noValidate>
      {state && !state.ok && <FormAlert>{state.error}</FormAlert>}
      <FieldErrorsContext value={state && !state.ok ? state.fieldErrors : undefined}>
        <PendingContext value={pending}>{children}</PendingContext>
      </FieldErrorsContext>
    </form>
  );
}

export function SubmitButton({ children, className, ...props }: React.ComponentProps<typeof Button>) {
  const pending = use(PendingContext);
  return (
    <Button type="submit" disabled={pending || props.disabled} className={className} {...props}>
      {pending && <Loader2 className="animate-spin" />}
      {children}
    </Button>
  );
}

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive dark:bg-input/30 [&>option]:bg-popover",
        className,
      )}
      {...props}
    />
  );
}
