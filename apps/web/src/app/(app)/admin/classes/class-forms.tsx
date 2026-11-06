"use client";

import { Plus } from "lucide-react";
import { FormDialog } from "@/components/forms/form-dialog";
import { SelectField, TextField } from "@/components/forms/inputs";
import { DeleteButton, EditButton } from "@/components/row-actions";
import { Button } from "@/components/ui/button";
import { createClassAction, deleteClassAction, updateClassAction } from "@/server/actions/classes";

type Opt = { value: string; label: string };

export function AddClassDialog({
  departments,
  years,
  programmes,
  faculty,
  defaultDepartmentId,
}: {
  departments: Opt[];
  years: Opt[];
  programmes: Opt[];
  faculty: Opt[];
  defaultDepartmentId?: string | null;
}) {
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <Plus className="mr-1.5 size-4" /> Add class
        </Button>
      }
      title="Create class (division)"
      description="Classes organise students into branches, semesters and sections (e.g. CSE · Sem 3 · A)."
      action={createClassAction}
      submitLabel="Create class"
    >
      <SelectField
        name="departmentId"
        label="Branch"
        options={departments}
        defaultValue={defaultDepartmentId ?? departments[0]?.value}
        required
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          name="semesterNumber"
          label="Semester"
          type="number"
          min={1}
          max={12}
          defaultValue={1}
          required
        />
        <TextField name="section" label="Section" placeholder="A" defaultValue="A" required />
      </div>
      <TextField name="name" label="Class name (optional)" placeholder="e.g. CSE · Sem 3 · A" optional hint="Leave blank to auto-generate from branch, semester and section." />
      {programmes.length > 0 && (
        <SelectField name="programmeId" label="Programme" options={programmes} placeholder="Optional programme…" optional />
      )}
      {years.length > 0 && (
        <SelectField name="academicYearId" label="Academic year" options={years} placeholder="Optional academic year…" optional />
      )}
      {faculty.length > 0 && (
        <SelectField name="advisorId" label="Class advisor / mentor" options={faculty} placeholder="Optional advisor…" optional />
      )}
    </FormDialog>
  );
}

export function ClassRowActions({
  classId,
  name,
  semesterNumber,
  section,
  advisorId,
  programmeId,
  programmes,
  faculty,
}: {
  classId: string;
  name: string;
  semesterNumber: number;
  section: string;
  advisorId: string | null;
  programmeId: string | null;
  programmes: Opt[];
  faculty: Opt[];
}) {
  return (
    <span className="flex items-center">
      <EditButton title={`Edit ${name}`} action={updateClassAction}>
        <input type="hidden" name="classId" value={classId} />
        <TextField name="name" label="Class name" defaultValue={name} required />
        <div className="grid grid-cols-2 gap-3">
          <TextField name="semesterNumber" label="Semester" type="number" min={1} max={12} defaultValue={semesterNumber} required />
          <TextField name="section" label="Section" defaultValue={section} required />
        </div>
        {programmes.length > 0 && (
          <SelectField name="programmeId" label="Programme" options={programmes} defaultValue={programmeId ?? ""} placeholder="— None —" optional />
        )}
        {faculty.length > 0 && (
          <SelectField name="advisorId" label="Class advisor" options={faculty} defaultValue={advisorId ?? ""} placeholder="— None —" optional />
        )}
      </EditButton>
      <DeleteButton
        title={`Delete ${name}?`}
        description="This removes the class and unlinks all course enrollments. Students are not deleted from the institution."
        onConfirm={() => deleteClassAction(classId)}
      />
    </span>
  );
}
