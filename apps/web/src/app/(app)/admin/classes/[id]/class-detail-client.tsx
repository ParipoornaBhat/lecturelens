"use client";

import { LinkIcon, Loader2, Unlink, UserCheck, UserMinus, UserPlus } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { FormDialog } from "@/components/forms/form-dialog";
import { SelectField } from "@/components/forms/inputs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  addStudentsToClassAction,
  assignClassAdvisorAction,
  linkCourseOfferingAction,
  removeStudentFromClassAction,
  unlinkCourseOfferingAction,
} from "@/server/actions/classes";

type Opt = { value: string; label: string };

export function AssignAdvisorButton({
  classId,
  currentAdvisorId,
  faculty,
}: {
  classId: string;
  currentAdvisorId: string | null;
  faculty: Opt[];
}) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <UserCheck className="mr-1.5 size-4" />
          {currentAdvisorId ? "Change advisor" : "Assign advisor"}
        </Button>
      }
      title="Class Advisor / Mentor"
      description="The faculty member responsible for this section's academic oversight."
      action={assignClassAdvisorAction}
      submitLabel="Save advisor"
    >
      <input type="hidden" name="classId" value={classId} />
      <SelectField
        name="advisorId"
        label="Select faculty"
        options={faculty}
        defaultValue={currentAdvisorId ?? ""}
        placeholder="— No advisor —"
      />
    </FormDialog>
  );
}

export function AddStudentsDialog({
  classId,
  className,
}: {
  classId: string;
  className: string;
}) {
  return (
    <FormDialog
      trigger={
        <Button size="sm">
          <UserPlus className="mr-1.5 size-4" /> Add students
        </Button>
      }
      title={`Add students to ${className}`}
      description="Paste emails or roll numbers (one per line or CSV), or upload a CSV file. Any linked courses will automatically enroll these students."
      action={addStudentsToClassAction}
      submitLabel="Add students"
    >
      <input type="hidden" name="classId" value={classId} />
      <div className="grid gap-2">
        <Label htmlFor="students-file">Upload CSV</Label>
        <input
          id="students-file"
          type="file"
          name="file"
          accept=".csv,text/csv,.txt"
          className="text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5 file:text-sm"
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="students-text">…or paste rows / emails / roll numbers</Label>
        <Textarea
          id="students-text"
          name="text"
          rows={6}
          placeholder={"aarav.patel@college.edu\ndiya.nair@college.edu\n4NM24CS001, Aarav Patel, aarav.patel@college.edu\n4NM24CS002"}
          className="font-mono text-xs"
        />
        <p className="text-[11px] text-muted-foreground">
          Format: one per line. Can be just college email, roll number/USN, or full CSV row (Name, Roll, Email).
        </p>
      </div>
    </FormDialog>
  );
}

export function RemoveStudentButton({
  classId,
  userId,
  studentName,
}: {
  classId: string;
  userId: string;
  studentName: string;
}) {
  const [pending, start] = useTransition();

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Remove from class">
            <UserMinus className="size-4" />
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {studentName} from this class?</AlertDialogTitle>
          <AlertDialogDescription>
            This student will be removed from this class section and dropped from all courses linked to this class. Their LectureLens account and previous study records are preserved.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await removeStudentFromClassAction(classId, userId);
                if (r.ok) toast.success(r.message ?? "Removed from class");
                else toast.error(r.error);
              })
            }
          >
            {pending ? <Loader2 className="animate-spin size-4" /> : "Remove from class"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function LinkCourseDialog({
  classId,
  memberCount,
  availableOfferings,
}: {
  classId: string;
  memberCount: number;
  availableOfferings: Opt[];
}) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm">
          <LinkIcon className="mr-1.5 size-4" /> Link course
        </Button>
      }
      title="Link course offering"
      description={`Linking a course immediately enrolls all ${memberCount} student(s) in this class. Any students added to this class later will also be enrolled automatically.`}
      action={linkCourseOfferingAction}
      submitLabel="Link & enroll students"
    >
      <input type="hidden" name="classId" value={classId} />
      <SelectField
        name="offeringId"
        label="Course offering"
        options={availableOfferings}
        placeholder="Choose a course section…"
        required
      />
    </FormDialog>
  );
}

export function UnlinkCourseButton({
  classId,
  offeringId,
  courseTitle,
}: {
  classId: string;
  offeringId: string;
  courseTitle: string;
}) {
  const [pending, start] = useTransition();

  return (
    <AlertDialog>
      <AlertDialogTrigger
        render={
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" title="Unlink course">
            <Unlink className="size-4" />
          </Button>
        }
      />
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Unlink {courseTitle}?</AlertDialogTitle>
          <AlertDialogDescription>
            This class will no longer take this course offering. Existing student progress and lecture notes remain accessible.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await unlinkCourseOfferingAction(classId, offeringId);
                if (r.ok) toast.success(r.message ?? "Course unlinked");
                else toast.error(r.error);
              })
            }
          >
            {pending ? <Loader2 className="animate-spin size-4" /> : "Unlink course"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
