"use client";

import { Plus } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/forms/form-dialog";
import { CheckboxField, SelectField, TextField } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { createAcademicYearAction, createDepartmentAction, createProgrammeAction, setCurrentYearAction } from "@/server/actions/admin";

const AddBtn = ({ label }: { label: string }) => (
  <Button variant="outline" size="sm">
    <Plus /> {label}
  </Button>
);

export function AddDepartment() {
  return (
    <FormDialog trigger={<AddBtn label="Department" />} title="Add department" action={createDepartmentAction} submitLabel="Create department">
      <TextField name="name" label="Name" placeholder="Computer Science & Engineering" required />
      <TextField name="code" label="Code" placeholder="CSE" required hint="Short unique code" />
    </FormDialog>
  );
}

export function AddProgramme({ departments }: { departments: { value: string; label: string }[] }) {
  return (
    <FormDialog trigger={<AddBtn label="Programme" />} title="Add programme" action={createProgrammeAction} submitLabel="Create programme">
      <SelectField name="departmentId" label="Department" options={departments} placeholder="Choose…" required />
      <TextField name="name" label="Name" placeholder="B.Tech Computer Science" required />
      <div className="grid grid-cols-3 gap-3">
        <TextField name="code" label="Code" placeholder="BTCS" required />
        <SelectField
          name="level"
          label="Level"
          defaultValue="undergraduate"
          options={["undergraduate", "postgraduate", "doctoral", "diploma"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))}
        />
        <TextField name="durationYears" label="Years" type="number" min={1} max={8} defaultValue={4} />
      </div>
    </FormDialog>
  );
}

export function AddYear() {
  return (
    <FormDialog trigger={<AddBtn label="Academic year" />} title="Add academic year" action={createAcademicYearAction} submitLabel="Create year">
      <TextField name="label" label="Label" placeholder="2027–28" required />
      <div className="grid grid-cols-2 gap-3">
        <TextField name="startsOn" label="Starts" type="date" required />
        <TextField name="endsOn" label="Ends" type="date" required />
      </div>
      <TextField name="semesterCount" label="Number of semesters" type="number" min={1} max={4} defaultValue={2} />
      <CheckboxField name="isCurrent" label="Make this the current academic year" />
    </FormDialog>
  );
}

export function MakeCurrentButton({ yearId }: { yearId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await setCurrentYearAction(yearId);
          if (r.ok) toast.success(r.message ?? "Updated");
          else toast.error(r.error);
        })
      }
    >
      Make current
    </Button>
  );
}
