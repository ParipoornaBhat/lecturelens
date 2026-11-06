"use client";

import { CalendarClock, Mic, PenTool, Presentation } from "lucide-react";
import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/forms/inputs";
import { createLectureAction } from "@/server/actions/lectures";
import { LECTURE_LANGUAGES } from "@/lib/validation/lecture";

export function NewLectureForm({
  offerings,
  units,
  defaultOffering,
}: {
  offerings: { id: string; label: string; semester: string }[];
  units: { offeringId: string; unitId: string; title: string }[];
  defaultOffering: string;
}) {
  const [offeringId, setOfferingId] = useState(defaultOffering);
  const unitOpts = units.filter((u) => u.offeringId === offeringId).map((u) => ({ value: u.unitId, label: u.title }));

  return (
    <div className="grid gap-6 md:grid-cols-[1fr_240px]">
      <div className="rounded-xl border bg-card p-6">
        <ActionForm action={createLectureAction} resetOnSuccess={false}>
          <SelectField
            name="offeringId"
            label="Course"
            options={offerings.map((o) => ({ value: o.id, label: o.label }))}
            value={offeringId}
            onChange={(e) => setOfferingId(e.target.value)}
            hint={offerings.find((o) => o.id === offeringId)?.semester}
          />
          <SelectField key={offeringId} name="unitId" label="Unit" options={unitOpts} placeholder={unitOpts.length ? "Not linked to a unit" : "This course has no units"} optional />
          <SelectField
            name="language"
            label="Teaching language"
            defaultValue="en"
            options={Object.entries(LECTURE_LANGUAGES).map(([value, label]) => ({ value, label }))}
            hint="Mixed Kannada + English works when you switch languages mid-sentence; notes are written in English."
          />
          <TextField name="title" label="Lecture title" placeholder="Binary search trees: insertion and deletion" required autoFocus />
          <TextField name="topic" label="Topic" placeholder="BST invariant, operations and complexity" optional />
          <TextAreaField
            name="objectives"
            label="Learning objectives"
            optional
            rows={4}
            placeholder={"One per line\nState the BST ordering invariant\nTrace insertion and deletion"}
            hint="Used to structure generated notes and to check quiz coverage."
          />
          <TextField name="scheduledAt" label="Scheduled for" type="datetime-local" optional hint="Leave empty to start now." />
          <div className="flex flex-wrap gap-2 pt-2">
            <SubmitButton name="intent" value="start" size="lg" className="h-10 px-4">
              Continue to lecture workspace
            </SubmitButton>
            <SubmitButton name="intent" value="schedule" variant="outline" size="lg" className="h-10">
              <CalendarClock /> Save for later
            </SubmitButton>
          </div>
        </ActionForm>
      </div>
      <aside className="grid content-start gap-3 text-sm">
        <p className="font-medium">In the workspace you can</p>
        {[
          [Mic, "Record your explanation with a live transcript"],
          [PenTool, "Write on a multi-page smart board"],
          [Presentation, "Present a PPTX or PDF deck, aligned to the timeline"],
        ].map(([Icon, t]) => {
          const I = Icon as typeof Mic;
          return (
            <div key={t as string} className="flex items-start gap-3 rounded-lg border bg-card p-3">
              <I className="mt-0.5 size-4 shrink-0 text-primary" />
              <span className="text-muted-foreground">{t as string}</span>
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">Recording only starts when you press Start and confirm classroom consent.</p>
      </aside>
    </div>
  );
}
