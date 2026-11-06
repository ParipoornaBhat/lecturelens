"use client";

import { GraduationCap, Loader2, Upload, Users } from "lucide-react";
import { useActionState } from "react";
import { FormAlert } from "@/components/forms/field";
import { NativeSelect } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { extendedImportListAction } from "@/server/actions/classes";

export function ImportForms({ offerings }: { offerings: { value: string; label: string }[] }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ImportCard
        kind="students"
        icon={GraduationCap}
        title="Class list"
        hint="Columns: name, USN, college email, branch, semester, section"
        example={"name,usn,email,branch,semester,section\nAarav Patel,4NM24CS001,aarav.patel@college.edu,CSE,3,A\nDiya Nair,4NM24CS002,diya.nair@college.edu,CSE,3,A"}
        offerings={offerings}
      />
      <ImportCard
        kind="faculty"
        icon={Users}
        title="Faculty list"
        hint="Columns: name, college email, branch code, course code, section (optional)"
        example={"name,email,branch,course,section\nPriya Sharma,priya.sharma@college.edu,CSE,CS201,A"}
      />
    </div>
  );
}

function ImportCard({
  kind,
  icon: Icon,
  title,
  hint,
  example,
  offerings,
}: {
  kind: "students" | "faculty";
  icon: typeof Users;
  title: string;
  hint: string;
  example: string;
  offerings?: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(extendedImportListAction, undefined);
  return (
    <form action={action} className="grid content-start gap-4 rounded-xl border bg-card p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-4" />
        </span>
        <div>
          <h2 className="font-medium">{title}</h2>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
      </div>
      <input type="hidden" name="kind" value={kind} />
      {offerings && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${kind}-offering`}>Direct course enrollment (optional)</Label>
          <NativeSelect id={`${kind}-offering`} name="offeringId" defaultValue="">
            <option value="">None (class groups handle enrollment automatically)</option>
            {offerings.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
          <p className="text-[11px] text-muted-foreground">
            If branch, semester and section columns are included in your CSV, classes are automatically created or reused and linked courses are enrolled.
          </p>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor={`${kind}-file`}>Upload CSV</Label>
        <input
          id={`${kind}-file`}
          type="file"
          name="file"
          accept=".csv,text/csv,.txt"
          className="text-sm file:mr-3 file:rounded-md file:border file:bg-muted file:px-3 file:py-1.5 file:text-sm"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${kind}-text`}>…or paste rows</Label>
        <Textarea
          id={`${kind}-text`}
          name="text"
          rows={6}
          placeholder={example}
          className="font-mono text-xs"
        />
      </div>
      {state && !state.ok && <FormAlert>{state.error}</FormAlert>}
      {state?.ok && (
        <FormAlert tone="success">
          {state.message}
          {state.data && state.data.skipped.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs">
              {state.data.skipped.slice(0, 10).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          )}
        </FormAlert>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Upload />} Import {kind}
        </Button>
      </div>
    </form>
  );
}
