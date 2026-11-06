"use client";

import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { SelectField, TextAreaField, TextField } from "@/components/forms/inputs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { createRoleAction, deleteRoleAction, updateRoleAction } from "@/server/actions/admin";

export function CreateRole({ roles }: { roles: { key: string; name: string }[] }) {
  return (
    <FormDialog
      trigger={<Button><Plus /> New role</Button>}
      title="Create a custom role"
      description="Custom roles add permissions on top of course assignments. Administrator-only permissions are never copied automatically."
      action={createRoleAction}
      submitLabel="Create role"
    >
      <TextField name="name" label="Role name" placeholder="Head of Department" required />
      <TextAreaField name="description" label="Description" optional rows={2} placeholder="Reviews lecture material and analytics across the department." />
      <SelectField
        name="copyFrom"
        label="Start from"
        optional
        placeholder="No permissions (start empty)"
        options={roles.filter((r) => r.key !== "admin").map((r) => ({ value: r.key, label: `Copy permissions of ${r.name}` }))}
      />
    </FormDialog>
  );
}

export function RoleHeaderMenu({ roleKey, name, description, members }: { roleKey: string; name: string; description: string | null; members: number }) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`Manage ${name}`} />}>
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          <DropdownMenuItem onClick={() => setEditOpen(true)}><Pencil /> Rename</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}><Trash2 /> Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Edit role</DialogTitle></DialogHeader>
          <ActionForm action={updateRoleAction} onSuccess={() => setEditOpen(false)} resetOnSuccess={false}>
            <input type="hidden" name="roleKey" value={roleKey} />
            <TextField name="name" label="Role name" defaultValue={name} required />
            <TextAreaField name="description" label="Description" defaultValue={description ?? ""} optional rows={2} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
              <SubmitButton>Save</SubmitButton>
            </div>
          </ActionForm>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {members > 0
                ? `${members} ${members === 1 ? "person has" : "people have"} this role. Remove it from them on the People page first.`
                : "This removes the role and its permission grants. This can't be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={members > 0 || pending}
              onClick={() =>
                start(async () => {
                  const r = await deleteRoleAction(roleKey);
                  if (r.ok) toast.success(r.message ?? "Deleted");
                  else toast.error(r.error);
                  setDeleteOpen(false);
                })
              }
            >
              Delete role
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
