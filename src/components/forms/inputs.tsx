"use client";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, useFieldError } from "./action-form";
import { Field } from "./field";

/** Inputs wired to <ActionForm> field errors. */
export function TextField({
  name,
  label,
  hint,
  optional,
  ...props
}: { name: string; label: string; hint?: React.ReactNode; optional?: boolean } & React.ComponentProps<typeof Input>) {
  const error = useFieldError(name);
  return (
    <Field label={label} htmlFor={name} error={error} hint={hint} optional={optional}>
      <Input id={name} name={name} aria-invalid={!!error} {...props} />
    </Field>
  );
}

export function TextAreaField({
  name,
  label,
  hint,
  optional,
  ...props
}: { name: string; label: string; hint?: React.ReactNode; optional?: boolean } & React.ComponentProps<typeof Textarea>) {
  const error = useFieldError(name);
  return (
    <Field label={label} htmlFor={name} error={error} hint={hint} optional={optional}>
      <Textarea id={name} name={name} aria-invalid={!!error} {...props} />
    </Field>
  );
}

export function SelectField({
  name,
  label,
  hint,
  optional,
  options,
  placeholder,
  ...props
}: {
  name: string;
  label: string;
  hint?: React.ReactNode;
  optional?: boolean;
  placeholder?: string;
  options: { value: string; label: string }[];
} & React.ComponentProps<"select">) {
  const error = useFieldError(name);
  return (
    <Field label={label} htmlFor={name} error={error} hint={hint} optional={optional}>
      <NativeSelect id={name} name={name} aria-invalid={!!error} {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
}

export function CheckboxField({ name, label, hint, defaultChecked }: { name: string; label: string; hint?: string; defaultChecked?: boolean }) {
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 size-4 rounded accent-[var(--primary)]" />
      <span>
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}
