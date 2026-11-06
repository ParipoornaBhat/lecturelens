"use client";

import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { TextField } from "@/components/forms/inputs";
import { changePasswordAction, updateProfileAction } from "@/server/actions/auth";
import { signOutOtherDevicesAction } from "@/server/actions/manage";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";

export function ProfileForm({ displayName, title }: { displayName: string; title: string }) {
  return (
    <ActionForm action={updateProfileAction} resetOnSuccess={false}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="displayName" label="Display name" defaultValue={displayName} required />
        <TextField name="title" label="Title" defaultValue={title} optional placeholder="Associate Professor" />
      </div>
      <div><SubmitButton>Save profile</SubmitButton></div>
    </ActionForm>
  );
}

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction}>
      <TextField name="current" label="Current password" type="password" autoComplete="current-password" required />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField name="password" label="New password" type="password" autoComplete="new-password" required hint="At least 10 characters, including a letter and a number." />
        <TextField name="confirm" label="Confirm new password" type="password" autoComplete="new-password" required />
      </div>
      <div><SubmitButton>Change password</SubmitButton></div>
    </ActionForm>
  );
}

export function SignOutOthers() {
  return (
    <ConfirmAction
      trigger={<Button variant="outline" size="sm">Sign out other devices</Button>}
      title="Sign out all other devices?"
      description="Every session except this one ends immediately."
      confirmLabel="Sign out others"
      onConfirm={() => signOutOtherDevicesAction()}
    />
  );
}
