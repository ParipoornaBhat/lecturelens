"use client";

import { Plus } from "lucide-react";
import { FormDialog } from "@/components/forms/form-dialog";
import { SelectField, TextField } from "@/components/forms/inputs";
import { DeleteButton, EditButton } from "@/components/row-actions";
import { Button } from "@/components/ui/button";
import {
  deleteAcademicYearAction,
  deleteDepartmentAction,
  deleteProgrammeAction,
  deleteSemesterAction,
  updateAcademicYearAction,
  updateDepartmentAction,
  updateProgrammeAction,
  upsertSemesterAction,
} from "@/server/actions/manage";

type Opt = { value: string; label: string };

export function DepartmentActions({ d }: { d: { id: string; name: string; code: string } }) {
  return (
    <span className="flex">
      <EditButton title="Edit department" action={updateDepartmentAction}>
        <input type="hidden" name="id" value={d.id} />
        <TextField name="name" label="Name" defaultValue={d.name} required />
        <TextField name="code" label="Code" defaultValue={d.code} required />
      </EditButton>
      <DeleteButton title={`Delete ${d.name}?`} description="Only empty departments (no programmes or courses) can be deleted." onConfirm={() => deleteDepartmentAction(d.id)} />
    </span>
  );
}

export function ProgrammeActions({ p, departments }: { p: { id: string; name: string; code: string; level: string; durationYears: number | null; departmentId: string }; departments: Opt[] }) {
  return (
    <span className="flex">
      <EditButton title="Edit programme" action={updateProgrammeAction}>
        <input type="hidden" name="id" value={p.id} />
        <SelectField name="departmentId" label="Department" options={departments} defaultValue={p.departmentId} />
        <TextField name="name" label="Name" defaultValue={p.name} required />
        <div className="grid grid-cols-3 gap-3">
          <TextField name="code" label="Code" defaultValue={p.code} required />
          <SelectField name="level" label="Level" defaultValue={p.level} options={["undergraduate", "postgraduate", "doctoral", "diploma"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} />
          <TextField name="durationYears" label="Years" type="number" min={1} max={8} defaultValue={p.durationYears ?? ""} />
        </div>
      </EditButton>
      <DeleteButton title={`Delete ${p.name}?`} description="Programmes with courses can't be deleted." onConfirm={() => deleteProgrammeAction(p.id)} />
    </span>
  );
}

export function YearActions({ y }: { y: { id: string; label: string; startsOn: string; endsOn: string } }) {
  return (
    <span className="flex">
      <EditButton title="Edit academic year" action={updateAcademicYearAction}>
        <input type="hidden" name="id" value={y.id} />
        <TextField name="label" label="Label" defaultValue={y.label} required />
        <div className="grid grid-cols-2 gap-3">
          <TextField name="startsOn" label="Starts" type="date" defaultValue={y.startsOn} required />
          <TextField name="endsOn" label="Ends" type="date" defaultValue={y.endsOn} required />
        </div>
      </EditButton>
      <DeleteButton title={`Delete ${y.label}?`} description="Its semesters are deleted too. Years with course sections can't be deleted." onConfirm={() => deleteAcademicYearAction(y.id)} />
    </span>
  );
}

export function SemesterForm({ yearId, s, nextNumber }: { yearId: string; s?: { id: string; name: string; number: number; startsOn: string | null; endsOn: string | null }; nextNumber?: number }) {
  const fields = (
    <>
      {s && <input type="hidden" name="id" value={s.id} />}
      <input type="hidden" name="academicYearId" value={yearId} />
      <div className="grid grid-cols-[1fr_100px] gap-3">
        <TextField name="name" label="Name" defaultValue={s?.name ?? ""} placeholder="Odd semester 2027" required />
        <TextField name="number" label="Number" type="number" min={1} max={6} defaultValue={s?.number ?? nextNumber ?? 1} required />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField name="startsOn" label="Starts" type="date" defaultValue={s?.startsOn ?? ""} optional />
        <TextField name="endsOn" label="Ends" type="date" defaultValue={s?.endsOn ?? ""} optional />
      </div>
    </>
  );
  if (!s) {
    return (
      <FormDialog trigger={<Button variant="outline" size="xs"><Plus /> Semester</Button>} title="Add semester" action={upsertSemesterAction} submitLabel="Add semester">
        {fields}
      </FormDialog>
    );
  }
  return (
    <span className="inline-flex items-center">
      <EditButton title="Edit semester" action={upsertSemesterAction}>{fields}</EditButton>
      <DeleteButton title={`Delete ${s.name}?`} description="Semesters with course sections can't be deleted." onConfirm={() => deleteSemesterAction(s.id)} />
    </span>
  );
}
