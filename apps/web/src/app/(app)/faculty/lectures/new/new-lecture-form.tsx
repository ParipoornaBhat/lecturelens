"use client";

import {
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronRight,
  FileAudio,
  Loader2,
  Mic,
  PenTool,
  Presentation,
  Radio,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/forms/inputs";
import { MaterialsUploader } from "@/components/lecture/materials-uploader";
import { Button, buttonVariants } from "@/components/ui/button";
import { LECTURE_LANGUAGES } from "@/lib/validation/lecture";
import { cn } from "@/lib/utils";
import { createLectureAction } from "@/server/actions/lectures";
import { createLectureForUploadAction } from "./actions";

export type Mode = "live" | "recording" | "materials";

export function NewLectureForm({
  offerings,
  units,
  defaultOffering,
  initialMode = "live",
}: {
  offerings: { id: string; label: string; semester: string }[];
  units: { offeringId: string; unitId: string; title: string }[];
  defaultOffering: string;
  initialMode?: Mode;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [offeringId, setOfferingId] = useState(defaultOffering);
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [language, setLanguage] = useState("en");
  const [unitId, setUnitId] = useState("");
  const [objectives, setObjectives] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");

  // When uploading recording or materials, state tracks created lecture session ID
  const [createdLectureId, setCreatedLectureId] = useState<string | null>(null);
  const [isCreatingDraft, setIsCreatingDraft] = useState(false);

  const unitOpts = units
    .filter((u) => u.offeringId === offeringId)
    .map((u) => ({ value: u.unitId, label: u.title }));

  const handleCreateForUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter a lecture title.");
      return;
    }
    setIsCreatingDraft(true);
    try {
      const res = await createLectureForUploadAction({
        offeringId,
        title: title.trim(),
        topic: topic.trim() || undefined,
        language,
        unitId: unitId || undefined,
        objectives: objectives || undefined,
        scheduledAt: scheduledAt || undefined,
      });

      if (res.ok) {
        setCreatedLectureId(res.id);
        toast.success("Lecture created. Upload your materials below.");
      } else {
        toast.error(res.error);
      }
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setIsCreatingDraft(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Three-way Chooser Cards */}
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => {
            setMode("live");
            setCreatedLectureId(null);
          }}
          className={cn(
            "flex flex-col items-start gap-2.5 rounded-2xl border p-4 text-left transition-all",
            mode === "live"
              ? "border-primary bg-primary/5 ring-2 ring-primary/20 shadow-xs"
              : "border-border/80 bg-card hover:border-primary/40 hover:bg-muted/40",
          )}
        >
          <span
            className={cn(
              "flex size-10 items-center justify-center rounded-xl",
              mode === "live" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            <Mic className="size-5" />
          </span>
          <div>
            <p className="font-semibold text-foreground text-sm">Teach Live</p>
            <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
              Live microphone transcript, multi-page smart board and PDF/PPT slides.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("recording");
            setCreatedLectureId(null);
          }}
          className={cn(
            "flex flex-col items-start gap-2.5 rounded-2xl border p-4 text-left transition-all",
            mode === "recording"
              ? "border-primary bg-primary/5 ring-2 ring-primary/20 shadow-xs"
              : "border-border/80 bg-card hover:border-primary/40 hover:bg-muted/40",
          )}
        >
          <span
            className={cn(
              "flex size-10 items-center justify-center rounded-xl",
              mode === "recording" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            <FileAudio className="size-5" />
          </span>
          <div>
            <p className="font-semibold text-foreground text-sm">Upload a Recording</p>
            <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
              Import audio or video from your phone or voice recorder.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("materials");
            setCreatedLectureId(null);
          }}
          className={cn(
            "flex flex-col items-start gap-2.5 rounded-2xl border p-4 text-left transition-all",
            mode === "materials"
              ? "border-primary bg-primary/5 ring-2 ring-primary/20 shadow-xs"
              : "border-border/80 bg-card hover:border-primary/40 hover:bg-muted/40",
          )}
        >
          <span
            className={cn(
              "flex size-10 items-center justify-center rounded-xl",
              mode === "materials" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            <Camera className="size-5" />
          </span>
          <div>
            <p className="font-semibold text-foreground text-sm">Upload Slides + Board</p>
            <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
              Upload slide deck and photos of blackboard or whiteboard.
            </p>
          </div>
        </button>
      </div>

      {/* Main Form Body */}
      {mode === "live" && (
        <div className="grid gap-6 md:grid-cols-[1fr_260px]">
          <div className="rounded-2xl border bg-card p-6 shadow-xs">
            <ActionForm action={createLectureAction} resetOnSuccess={false}>
              <SelectField
                name="offeringId"
                label="Course & Section"
                options={offerings.map((o) => ({ value: o.id, label: o.label }))}
                value={offeringId}
                onChange={(e) => setOfferingId(e.target.value)}
                hint={offerings.find((o) => o.id === offeringId)?.semester}
              />
              <SelectField
                key={offeringId}
                name="unitId"
                label="Unit"
                options={unitOpts}
                placeholder={unitOpts.length ? "Not linked to a unit" : "This course has no units"}
                optional
              />
              <SelectField
                name="language"
                label="Teaching language"
                defaultValue="en"
                options={Object.entries(LECTURE_LANGUAGES).map(([value, label]) => ({ value, label }))}
                hint="Mixed Kannada + English works when you switch mid-sentence; notes are written in English."
              />
              <TextField
                name="title"
                label="Lecture title"
                placeholder="e.g. Binary Search Trees: Invariant & Rotations"
                required
                autoFocus
              />
              <TextField
                name="topic"
                label="Topic"
                placeholder="e.g. BST property, insertion, deletion, balancing"
                optional
              />
              <TextAreaField
                name="objectives"
                label="Learning objectives"
                optional
                rows={4}
                placeholder={"One per line\nState the BST ordering invariant\nTrace insertion and deletion\nAnalyze tree height vs lookup cost"}
                hint="Used to organize generated notes and check quiz coverage."
              />
              <TextField
                name="scheduledAt"
                label="Scheduled for"
                type="datetime-local"
                optional
                hint="Leave empty to start immediately."
              />
              <div className="flex flex-wrap gap-2.5 pt-3">
                <SubmitButton name="intent" value="start" size="lg" className="h-10 px-5 rounded-xl font-medium">
                  <Radio className="size-4 mr-1.5" /> Continue to live workspace
                </SubmitButton>
                <SubmitButton name="intent" value="schedule" variant="outline" size="lg" className="h-10 rounded-xl">
                  <CalendarClock className="size-4 mr-1.5" /> Save for later
                </SubmitButton>
              </div>
            </ActionForm>
          </div>

          <aside className="grid content-start gap-3 text-sm">
            <p className="font-semibold text-foreground">In the live workspace</p>
            {[
              [Mic, "Live voice transcription with speech-to-text fallback"],
              [PenTool, "Multi-page digital whiteboard with smooth ink"],
              [Presentation, "Slide deck presentation aligned with audio timeline"],
            ].map(([Icon, t]) => {
              const I = Icon as typeof Mic;
              return (
                <div key={t as string} className="flex items-start gap-3 rounded-xl border bg-card p-3 shadow-xs">
                  <I className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="text-muted-foreground text-xs leading-relaxed">{t as string}</span>
                </div>
              );
            })}
            <p className="text-xs text-muted-foreground/80 leading-relaxed">
              Recording only starts when you tap Start and verify classroom consent.
            </p>
          </aside>
        </div>
      )}

      {(mode === "recording" || mode === "materials") && (
        <div className="grid gap-6 md:grid-cols-[1fr_260px]">
          <div className="rounded-2xl border bg-card p-6 shadow-xs">
            {!createdLectureId ? (
              <form onSubmit={handleCreateForUpload} className="space-y-4">
                <div className="mb-4">
                  <h3 className="text-base font-semibold text-foreground">
                    {mode === "recording" ? "Upload phone recording" : "Upload slides & board photos"}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Step 1: Set lecture details. Step 2: Upload files. AI will transcribe and generate notes.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Course & Section</label>
                  <select
                    value={offeringId}
                    onChange={(e) => setOfferingId(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {offerings.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                {unitOpts.length > 0 && (
                  <div>
                    <label className="block text-sm font-medium mb-1">Unit (Optional)</label>
                    <select
                      value={unitId}
                      onChange={(e) => setUnitId(e.target.value)}
                      className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="">Not linked to a unit</option>
                      {unitOpts.map((u) => (
                        <option key={u.value} value={u.value}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium mb-1">Language</label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {Object.entries(LECTURE_LANGUAGES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">
                    Lecture title <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Operating Systems: Process Scheduling"
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Topic (Optional)</label>
                  <input
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. Round robin, multi-level feedback queues"
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium mb-1">Learning objectives (Optional)</label>
                  <textarea
                    rows={3}
                    value={objectives}
                    onChange={(e) => setObjectives(e.target.value)}
                    placeholder={"One per line\nDescribe round-robin scheduling\nCalculate turnaround time and response ratio"}
                    className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="pt-2">
                  <Button
                    type="submit"
                    disabled={isCreatingDraft || !title.trim()}
                    size="lg"
                    className="w-full sm:w-auto h-10 px-5 rounded-xl font-medium"
                  >
                    {isCreatingDraft ? (
                      <>
                        <Loader2 className="size-4 mr-2 animate-spin" /> Creating lecture…
                      </>
                    ) : (
                      <>
                        Continue to file upload <ChevronRight className="size-4 ml-1" />
                      </>
                    )}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-6">
                <div className="flex items-center gap-3 rounded-xl bg-success/10 p-3.5 border border-success/20">
                  <CheckCircle2 className="size-5 text-success shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">Lecture created: {title}</p>
                    <p className="text-xs text-muted-foreground">
                      Upload your {mode === "recording" ? "audio recording" : "slides and board photos"} below.
                    </p>
                  </div>
                </div>

                <div>
                  <h4 className="text-sm font-semibold mb-3">Upload files</h4>
                  <MaterialsUploader lectureId={createdLectureId} hasGenerated={false} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border/80">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setCreatedLectureId(null);
                      setTitle("");
                    }}
                    className="rounded-xl"
                  >
                    Add another lecture
                  </Button>
                  <Link
                    href={`/faculty/lectures/${createdLectureId}`}
                    className={cn(buttonVariants({ size: "default" }), "rounded-xl font-medium")}
                  >
                    View lecture details & review →
                  </Link>
                </div>
              </div>
            )}
          </div>

          <aside className="grid content-start gap-3 text-sm">
            <p className="font-semibold text-foreground">
              {mode === "recording" ? "Audio processing" : "Visual OCR"}
            </p>
            {mode === "recording" ? (
              <>
                <div className="rounded-xl border bg-card p-3 shadow-xs text-xs text-muted-foreground leading-relaxed">
                  <p className="font-medium text-foreground mb-1">Whisper Transcription</p>
                  Recordings are split into 4-minute Opus chunks and transcribed in parallel.
                </div>
                <div className="rounded-xl border bg-card p-3 shadow-xs text-xs text-muted-foreground leading-relaxed">
                  <p className="font-medium text-foreground mb-1">AI Notes & Flashcards</p>
                  Summaries, structured notes, formulas, and flashcards are generated automatically.
                </div>
              </>
            ) : (
              <>
                <div className="rounded-xl border bg-card p-3 shadow-xs text-xs text-muted-foreground leading-relaxed">
                  <p className="font-medium text-foreground mb-1">Board Vision OCR</p>
                  Handwritten blackboard and whiteboard photos are transcribed into editable text.
                </div>
                <div className="rounded-xl border bg-card p-3 shadow-xs text-xs text-muted-foreground leading-relaxed">
                  <p className="font-medium text-foreground mb-1">Slide Extraction</p>
                  PDF and PPTX decks are indexed slide by slide with titles and bullet points.
                </div>
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
