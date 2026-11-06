"use client";

import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { CheckboxField, TextField } from "@/components/forms/inputs";
import { saveSettingsAction } from "@/server/actions/admin";

export function SettingsForm(props: { rawAudioDays: number; intermediateDays: number; requireConsent: boolean; allowTraining: boolean }) {
  return (
    <ActionForm action={saveSettingsAction} resetOnSuccess={false}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="rawAudioDays" label="Keep raw lecture audio (days)" type="number" min={0} defaultValue={props.rawAudioDays} hint="0 = delete raw audio once transcription succeeds." />
        <TextField name="intermediateDays" label="Keep intermediate files (days)" type="number" min={0} defaultValue={props.intermediateDays} hint="Snapshots and provider outputs used during processing." />
      </div>
      <div className="grid gap-3 rounded-lg border bg-surface p-4">
        <CheckboxField name="requireConsent" defaultChecked={props.requireConsent} label="Require faculty to confirm recording notice and consent before capture" />
        <CheckboxField
          name="allowTraining"
          defaultChecked={props.allowTraining}
          label="Allow AI providers to use classroom recordings for model training"
          hint="Off by default. Only enable with explicit institutional authorisation."
        />
      </div>
      <div>
        <SubmitButton>Save settings</SubmitButton>
      </div>
    </ActionForm>
  );
}
