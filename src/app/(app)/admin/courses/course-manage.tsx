"use client";

import { ArrowDown, ArrowUp, PenLine, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { FormDialog } from "@/components/forms/form-dialog";
import { SelectField, TextAreaField, TextField } from "@/components/forms/inputs";
import { DeleteButton, EditButton } from "@/components/row-actions";
import { Button } from "@/components/ui/button";
import {
  deleteCourseAction,
  deleteOfferingAction,
  deleteOutcomeAction,
  deleteUnitAction,
  moveUnitAction,
  updateCourseAction,
  updateOfferingAction,
  updateUnitAction,
  upsertOutcomeAction,
} from "@/server/actions/manage";

type Opt = { value: string; label: string };
type Course = { id: string; code: string; title: string; description: string | null; credits: number | null; departmentId: string | null; programmeId: string | null };

export function CourseEditFields({ c, departments, programmes }: { c: Course; departments: Opt[]; programmes: Opt[] }) {
  return (
    <>
      <input type="hidden" name="id" value={c.id} />
      <div className="grid grid-cols-[140px_1fr] gap-3">
        <TextField name="code" label="Code" defaultValue={c.code} required />
        <TextField name="title" label="Title" defaultValue={c.title} required />
      </div>
      <TextAreaField name="description" label="Description" defaultValue={c.description ?? ""} optional rows={3} />
      <div className="grid grid-cols-3 gap-3">
        <SelectField name="departmentId" label="Department" options={departments} placeholder="—" defaultValue={c.departmentId ?? ""} />
        <SelectField name="programmeId" label="Programme" options={programmes} placeholder="—" defaultValue={c.programmeId ?? ""} />
        <TextField name="credits" label="Credits" type="number" min={0} max={20} defaultValue={c.credits ?? ""} />
      </div>
    </>
  );
}

export function CourseHeaderActions({ c, departments, programmes, afterDelete }: { c: Course; departments: Opt[]; programmes: Opt[]; afterDelete?: string }) {
  const router = useRouter();
  return (
    <div className="flex gap-2">
      <FormDialog wide trigger={<Button variant="outline"><PenLine /> Edit course</Button>} title="Edit course" action={updateCourseAction} submitLabel="Save changes">
        <CourseEditFields c={c} departments={departments} programmes={programmes} />
      </FormDialog>
      <ConfirmAction
        trigger={<Button variant="outline" className="text-destructive"><Trash2 /> Delete</Button>}
        title={`Delete ${c.code}?`}
        description="Deletes the course with its sections, units and outcomes. Courses with recorded lectures can't be deleted — archive their sections instead."
        confirmLabel="Delete course"
        onConfirm={() => deleteCourseAction(c.id)}
        onDone={() => afterDelete && router.push(afterDelete)}
      />
    </div>
  );
}

export function CourseRowActions({ c, departments, programmes }: { c: Course; departments: Opt[]; programmes: Opt[] }) {
  return (
    <span className="flex justify-end">
      <EditButton wide title="Edit course" action={updateCourseAction}>
        <CourseEditFields c={c} departments={departments} programmes={programmes} />
      </EditButton>
      <DeleteButton title={`Delete ${c.code}?`} description="Courses with recorded lectures can't be deleted." onConfirm={() => deleteCourseAction(c.id)} />
    </span>
  );
}

export function UnitRowActions({ courseId, unit, first, last }: { courseId: string; unit: { id: string; title: string }; first: boolean; last: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const move = (dir: "up" | "down") =>
    start(async () => {
      const r = await moveUnitAction(unit.id, courseId, dir);
      if (!r.ok) toast.error(r.error);
      router.refresh();
    });
  return (
    <span className="flex opacity-60 transition-opacity group-hover:opacity-100">
      <Button variant="ghost" size="icon-xs" disabled={first || pending} onClick={() => move("up")} aria-label="Move up"><ArrowUp /></Button>
      <Button variant="ghost" size="icon-xs" disabled={last || pending} onClick={() => move("down")} aria-label="Move down"><ArrowDown /></Button>
      <EditButton title="Rename unit" action={updateUnitAction}>
        <input type="hidden" name="id" value={unit.id} />
        <input type="hidden" name="courseId" value={courseId} />
        <TextField name="title" label="Unit title" defaultValue={unit.title} required />
      </EditButton>
      <DeleteButton title={`Remove “${unit.title}”?`} description="Lectures linked to this unit keep all their content." label="Remove" onConfirm={() => deleteUnitAction(unit.id, courseId)} />
    </span>
  );
}

export function AddOutcome({ courseId }: { courseId: string }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm"><Plus /> Outcome</Button>} title="Add learning outcome" action={upsertOutcomeAction} submitLabel="Add outcome">
      <input type="hidden" name="courseId" value={courseId} />
      <TextField name="code" label="Code" optional placeholder="Auto (CO4)" />
      <TextAreaField name="description" label="Outcome" rows={3} placeholder="Students will be able to…" required />
    </FormDialog>
  );
}

export function OutcomeRowActions({ courseId, o }: { courseId: string; o: { id: string; code: string; description: string } }) {
  return (
    <span className="flex opacity-60 transition-opacity group-hover:opacity-100">
      <EditButton title="Edit learning outcome" action={upsertOutcomeAction}>
        <input type="hidden" name="id" value={o.id} />
        <input type="hidden" name="courseId" value={courseId} />
        <TextField name="code" label="Code" defaultValue={o.code} />
        <TextAreaField name="description" label="Outcome" rows={3} defaultValue={o.description} required />
      </EditButton>
      <DeleteButton title={`Remove ${o.code}?`} label="Remove" onConfirm={() => deleteOutcomeAction(o.id, courseId)} />
    </span>
  );
}

export function OfferingActions({ courseId, o, semesters }: { courseId: string; o: { id: string; section: string; semesterId: string; status: string }; semesters: Opt[] }) {
  return (
    <span className="flex">
      <EditButton title={`Edit section ${o.section}`} action={updateOfferingAction}>
        <input type="hidden" name="id" value={o.id} />
        <input type="hidden" name="courseId" value={courseId} />
        <SelectField name="semesterId" label="Semester" options={semesters} defaultValue={o.semesterId} />
        <div className="grid grid-cols-2 gap-3">
          <TextField name="section" label="Section" defaultValue={o.section} required />
          <SelectField name="status" label="Status" defaultValue={o.status} options={[{ value: "active", label: "Active" }, { value: "archived", label: "Archived (read-only)" }]} />
        </div>
      </EditButton>
      <DeleteButton title={`Delete section ${o.section}?`} description="Removes staff assignments and enrollments. Sections with recorded lectures can't be deleted — archive them instead." onConfirm={() => deleteOfferingAction(o.id, courseId)} />
    </span>
  );
}
