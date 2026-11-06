"use client";

import { Printer } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { TextField } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { emailUsageReportAction } from "@/server/actions/reports";

export function PrintButton() {
  return (
    <Button type="button" variant="outline" className="h-9" onClick={() => window.print()}>
      <Printer /> Save as PDF
    </Button>
  );
}

export function EmailUsageForm({ from, to, defaultEmail }: { from: string; to: string; defaultEmail: string }) {
  return (
    <ActionForm action={emailUsageReportAction} resetOnSuccess={false} className="mt-4">
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="until" value={to} />
      <TextField name="to" label="Principal's email" type="email" defaultValue={defaultEmail} required />
      <SubmitButton>Email report</SubmitButton>
    </ActionForm>
  );
}
