"use client";

import { Plus, UserMinus, UserPlus, X } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/forms/form-dialog";
import { CheckboxField, SelectField, TextAreaField, TextField } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import {
  addUnitAction,
  assignStaffAction,
  createCourseAction,
  createOfferingAction,
  enrollStudentsAction,
  removeStaffAction,
  unenrollStudentAction,
} from "@/server/actions/admin";

type Opt = { value: string; label: string };

export function CreateCourse({ departments, programmes }: { departments: Opt[]; programmes: Opt[] }) {
  return (
    <FormDialog
      wide
      trigger={<Button><Plus /> New course</Button>}
      title="Create course"
      description="Units and learning outcomes help organise lectures and ground generated notes and quizzes."
      action={createCourseAction}
      submitLabel="Create course"
    >
      <div className="grid grid-cols-[140px_1fr] gap-3">
        <TextField name="code" label="Code" placeholder="CS201" required />
        <TextField name="title" label="Title" placeholder="Data Structures" required />
      </div>
      <TextAreaField name="description" label="Description" optional rows={2} />
      <div className="grid grid-cols-3 gap-3">
        <SelectField name="departmentId" label="Department" options={departments} placeholder="—" />
        <SelectField name="programmeId" label="Programme" options={programmes} placeholder="—" />
        <TextField name="credits" label="Credits" type="number" min={0} max={20} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextAreaField name="units" label="Units / modules" optional rows={4} placeholder={"One per line\nArrays & linked lists\nStacks & queues"} />
        <TextAreaField name="outcomes" label="Learning outcomes" optional rows={4} placeholder={"One per line\nAnalyse complexity of operations"} />
      </div>
    </FormDialog>
  );
}

export function AddOffering({ courseId, semesters }: { courseId: string; semesters: Opt[] }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm"><Plus /> Section</Button>} title="Open a section" action={createOfferingAction} submitLabel="Create section">
      <input type="hidden" name="courseId" value={courseId} />
      <SelectField name="semesterId" label="Semester" options={semesters} placeholder="Choose…" required />
      <TextField name="section" label="Section" defaultValue="A" required />
    </FormDialog>
  );
}

export function AddUnit({ courseId }: { courseId: string }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm"><Plus /> Unit</Button>} title="Add unit" action={addUnitAction} submitLabel="Add unit">
      <input type="hidden" name="courseId" value={courseId} />
      <TextField name="title" label="Unit title" required />
    </FormDialog>
  );
}

export function AssignStaff({ courseId, offeringId, candidates }: { courseId: string; offeringId: string; candidates: Opt[] }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm"><UserPlus /> Staff</Button>} title="Assign teaching staff" action={assignStaffAction} submitLabel="Assign">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="offeringId" value={offeringId} />
      <SelectField name="userId" label="Person" options={candidates} placeholder="Choose faculty or TA…" required />
      <SelectField
        name="role"
        label="Role in this section"
        defaultValue="faculty"
        options={[
          { value: "lead", label: "Lead faculty" },
          { value: "faculty", label: "Faculty" },
          { value: "ta", label: "Teaching assistant" },
        ]}
      />
      <div className="grid gap-2 rounded-lg border bg-surface p-3">
        <p className="text-xs font-medium text-muted-foreground">Teaching assistant permissions</p>
        <CheckboxField name="canReviewNotes" label="Can review notes and transcripts" />
        <CheckboxField name="canReviewQuizzes" label="Can review quizzes" />
      </div>
    </FormDialog>
  );
}

export function EnrollStudents({ courseId, offeringId }: { courseId: string; offeringId: string }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm"><UserPlus /> Students</Button>} title="Enroll students" action={enrollStudentsAction} submitLabel="Enroll">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="offeringId" value={offeringId} />
      <TextAreaField name="emails" label="Student emails" rows={6} placeholder={"aarav.patel@lecturelens.dev\nananya.iyer@lecturelens.dev"} hint="One per line, or separated by commas. Accounts must already exist with the Student role." />
    </FormDialog>
  );
}

export function RemoveStaffButton({ courseId, offeringId, userId }: { courseId: string; offeringId: string; userId: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Remove from section"
      disabled={pending}
      onClick={() => start(async () => { const r = await removeStaffAction(courseId, offeringId, userId); if (r.ok) toast.success(r.message ?? "Removed"); else toast.error(r.error); })}
    >
      <X />
    </Button>
  );
}

export function UnenrollButton({ courseId, offeringId, userId, name }: { courseId: string; offeringId: string; userId: string; name: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Remove ${name}`}
      disabled={pending}
      onClick={() => {
        if (!confirm(`Remove ${name} from this section?`)) return;
        start(async () => { const r = await unenrollStudentAction(courseId, offeringId, userId); if (r.ok) toast.success(r.message ?? "Removed"); else toast.error(r.error); });
      }}
    >
      <UserMinus />
    </Button>
  );
}
