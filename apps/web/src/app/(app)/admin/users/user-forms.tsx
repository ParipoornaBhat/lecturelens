"use client";

import {
  Ban,
  Eye,
  KeyRound,
  LogOut,
  Mail,
  MoreHorizontal,
  PenLine,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ControlledFormDialog, FormDialog } from "@/components/forms/form-dialog";
import { SelectField, TextField } from "@/components/forms/inputs";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { createUserAction, setUserRolesAction, setUserStatusAction } from "@/server/actions/admin";
import { inviteUserAction } from "@/server/actions/classes";
import { startImpersonationAction } from "@/server/actions/impersonation";
import { deleteUserAction, resetUserPasswordAction, revokeUserSessionsAction, updateUserAction } from "@/server/actions/manage";

export type RoleOption = { key: string; name: string; description: string | null; isSystem: boolean };

export function CreateUser({
  departments,
  roles,
  classes = [],
}: {
  departments: { value: string; label: string }[];
  roles: RoleOption[];
  classes?: { value: string; label: string }[];
}) {
  return (
    <FormDialog
      trigger={
        <Button>
          <UserPlus /> Add person
        </Button>
      }
      title="Add person"
      description="They can sign in immediately with the initial password."
      action={createUserAction}
      submitLabel="Create account"
    >
      <TextField name="displayName" label="Full name" required />
      <TextField name="email" label="Email" type="email" required />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          name="role"
          label="Role"
          defaultValue="student"
          options={roles.map((r) => ({ value: r.key, label: r.isSystem ? r.name : `${r.name} (custom)` }))}
        />
        <SelectField name="departmentId" label="Branch" options={departments} placeholder="—" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField name="title" label="Title" optional placeholder="Assistant Professor" />
        <TextField name="rollNumber" label="Roll number / USN" optional />
      </div>
      {classes.length > 0 && (
        <SelectField name="classGroupId" label="Class section" options={classes} placeholder="— Optional class —" optional />
      )}
      <TextField
        name="password"
        label="Initial password"
        type="text"
        required
        hint="At least 10 characters, including a letter and a number. Share it securely."
      />
    </FormDialog>
  );
}

export function InviteUserDialog({
  departments,
  roles,
  classes,
  defaultDepartmentId,
}: {
  departments: { value: string; label: string }[];
  roles: RoleOption[];
  classes: { value: string; label: string }[];
  defaultDepartmentId?: string | null;
}) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Mail className="mr-1.5 size-4" /> Invite person
        </Button>
      }
      title="Invite person to LectureLens"
      description="Sends an invitation link to their email so they can set their password or sign in with Google."
      action={inviteUserAction}
      submitLabel="Send invitation"
    >
      <TextField name="email" label="Email address" type="email" placeholder="faculty@college.edu" required />
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          name="role"
          label="Role"
          defaultValue="student"
          options={roles.map((r) => ({ value: r.key, label: r.isSystem ? r.name : `${r.name} (custom)` }))}
          required
        />
        <SelectField
          name="departmentId"
          label="Branch"
          options={departments}
          defaultValue={defaultDepartmentId ?? ""}
          placeholder="— Optional branch —"
          optional
        />
      </div>
      {classes.length > 0 && (
        <SelectField
          name="classGroupId"
          label="Class section (for students)"
          options={classes}
          placeholder="— Optional class —"
          optional
        />
      )}
    </FormDialog>
  );
}

export function UserRowActions({
  userId,
  name,
  status,
  roles,
  allRoles,
  isSelf,
  isAdmin,
  canImpersonate,
  details,
  departments,
}: {
  userId: string;
  name: string;
  status: string;
  roles: string[];
  allRoles: RoleOption[];
  isSelf: boolean;
  isAdmin: boolean;
  canImpersonate: boolean;
  details: { email: string; title: string | null; rollNumber: string | null; departmentId: string | null };
  departments: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editOpen, setEditOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [confirmKind, setConfirmKind] = useState<null | "suspend" | "delete" | "signout">(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>(roles);

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message ?? "Done");
      else toast.error(r.error);
      router.refresh();
    });

  const viewAsBlocked = isSelf
    ? "That's you"
    : isAdmin
      ? "Administrators can't be viewed as"
      : status !== "active"
        ? "Account isn't active"
        : null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`} disabled={pending} />}
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {canImpersonate && (
            <>
              <DropdownMenuItem disabled={!!viewAsBlocked} onClick={() => setViewOpen(true)}>
                <Eye /> View as {name.split(" ")[0]}
                {viewAsBlocked && <span className="ml-auto text-[10px] text-muted-foreground">{viewAsBlocked}</span>}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onClick={() => setEditOpen(true)}>
            <PenLine /> Edit details
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              setSelected(roles);
              setRolesOpen(true);
            }}
          >
            <ShieldCheck /> Edit roles
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setPwOpen(true)}>
            <KeyRound /> Reset password
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setConfirmKind("signout")}>
            <LogOut /> Sign out everywhere
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {status === "active" ? (
            <DropdownMenuItem disabled={isSelf} onClick={() => setConfirmKind("suspend")}>
              <Ban /> Suspend account
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => run(() => setUserStatusAction(userId, "active"))}>
              <UserCheck /> Reactivate account
            </DropdownMenuItem>
          )}
          <DropdownMenuItem variant="destructive" disabled={isSelf} onClick={() => setConfirmKind("delete")}>
            <Trash2 /> Delete account…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ControlledFormDialog
        open={editOpen}
        onOpenChange={(o) => {
          setEditOpen(o);
          if (!o) router.refresh();
        }}
        title={`Edit ${name}`}
        action={updateUserAction}
        submitLabel="Save changes"
      >
        <input type="hidden" name="id" value={userId} />
        <TextField name="displayName" label="Full name" defaultValue={name} required />
        <TextField name="email" label="Email" type="email" defaultValue={details.email} required />
        <div className="grid grid-cols-2 gap-3">
          <TextField name="title" label="Title" defaultValue={details.title ?? ""} optional />
          <TextField name="rollNumber" label="Roll number / USN" defaultValue={details.rollNumber ?? ""} optional />
        </div>
        <SelectField
          name="departmentId"
          label="Branch"
          options={departments}
          placeholder="—"
          defaultValue={details.departmentId ?? ""}
        />
      </ControlledFormDialog>
      <ControlledFormDialog
        open={pwOpen}
        onOpenChange={setPwOpen}
        title={`Reset password for ${name}`}
        description="They will be signed out everywhere and must use the new password."
        action={resetUserPasswordAction}
        submitLabel="Reset password"
      >
        <input type="hidden" name="id" value={userId} />
        <TextField
          name="password"
          label="New password"
          type="text"
          required
          hint="At least 10 characters, including a letter and a number. Share it securely."
        />
      </ControlledFormDialog>
      <AlertDialog open={!!confirmKind} onOpenChange={(o) => !o && setConfirmKind(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmKind === "delete"
                ? `Delete the account of ${name}?`
                : confirmKind === "suspend"
                  ? `Suspend ${name}?`
                  : `Sign ${name} out everywhere?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmKind === "delete"
                ? "This permanently removes the account and their personal records (enrollments, quiz attempts, questions). Use this for data-deletion requests. Faculty who recorded lectures can only be suspended."
                : confirmKind === "suspend"
                  ? "They are signed out immediately and cannot sign in or open lecture links until reactivated."
                  : "All their active sessions end immediately."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmKind === "signout" ? "default" : "destructive"}
              disabled={pending}
              onClick={() => {
                const k = confirmKind;
                setConfirmKind(null);
                if (k === "delete") run(() => deleteUserAction(userId));
                if (k === "suspend") run(() => setUserStatusAction(userId, "suspended"));
                if (k === "signout") run(() => revokeUserSessionsAction(userId));
              }}
            >
              {confirmKind === "delete" ? "Delete permanently" : confirmKind === "suspend" ? "Suspend" : "Sign out"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={rolesOpen} onOpenChange={setRolesOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Roles for {name}</DialogTitle>
            <DialogDescription>
              Roles grant permissions; course access also requires assignment or enrollment. Create custom roles on the Roles page.
            </DialogDescription>
          </DialogHeader>
          <div className="grid max-h-[55vh] gap-2 overflow-y-auto">
            {allRoles.map((r) => (
              <label
                key={r.key}
                className="flex items-start gap-3 rounded-lg border p-3 text-sm has-checked:border-primary has-checked:bg-accent/50"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--primary)]"
                  checked={selected.includes(r.key)}
                  onChange={(e) =>
                    setSelected((s) => (e.target.checked ? [...s, r.key] : s.filter((x) => x !== r.key)))
                  }
                />
                <span>
                  <span className="font-medium">{r.name}</span>
                  {!r.isSystem && (
                    <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground uppercase">
                      Custom
                    </span>
                  )}
                  {r.description && <span className="block text-xs text-muted-foreground">{r.description}</span>}
                </span>
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRolesOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending || selected.length === 0}
              onClick={() => {
                run(() => setUserRolesAction(userId, selected));
                setRolesOpen(false);
              }}
            >
              Save roles
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Eye className="size-5" />
            </span>
            <DialogTitle>View the portal as {name}?</DialogTitle>
            <DialogDescription>Use this to troubleshoot what someone sees. Their data stays protected:</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-1.5 text-sm text-muted-foreground">
            <li>• Works exactly like the user&apos;s own login, with their permissions.</li>
            <li>• Ends automatically after 60 minutes.</li>
            <li>• Start and end are recorded in the audit log.</li>
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await startImpersonationAction(userId);
                  if (r && !r.ok) toast.error(r.error);
                })
              }
            >
              <Eye /> View as {name.split(" ")[0]}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
