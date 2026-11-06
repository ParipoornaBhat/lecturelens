"use client";

import { PenLine, Trash2 } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/server/errors";

/** Small inline Edit button that opens a form dialog bound to a server action. */
export function EditButton({ title, action, children, label = "Edit", wide }: { title: string; action: (p: ActionResult | undefined, f: FormData) => Promise<ActionResult>; children: React.ReactNode; label?: string; wide?: boolean }) {
  return (
    <FormDialog wide={wide} trigger={<Button variant="ghost" size="icon-sm" aria-label={label} title={label}><PenLine /></Button>} title={title} action={action} submitLabel="Save changes">
      {children}
    </FormDialog>
  );
}

/** Small inline Delete button with confirmation. */
export function DeleteButton({ title, description, onConfirm, label = "Delete" }: { title: string; description?: React.ReactNode; onConfirm: () => Promise<ActionResult>; label?: string }) {
  return (
    <ConfirmAction
      trigger={<Button variant="ghost" size="icon-sm" aria-label={label} title={label} className="text-muted-foreground hover:text-destructive"><Trash2 /></Button>}
      title={title}
      description={description}
      confirmLabel={label}
      onConfirm={onConfirm}
    />
  );
}
