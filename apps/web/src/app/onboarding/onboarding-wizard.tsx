"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  GraduationCap,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  finishOnboardingAction,
  inviteMembersAction,
  saveAcademicYearAction,
  saveBranchesAction,
  saveFirstCourseAndClassAction,
} from "./actions";

export type OnboardingInitialData = {
  institution: {
    id: string;
    name: string;
    slug: string;
  };
  departments: { id: string; name: string; code: string }[];
  academicYears: { id: string; label: string; startsOn: string; endsOn: string }[];
  semesters: { id: string; number: number; name: string }[];
  invitationCount: number;
  courses: { id: string; code: string; title: string }[];
  classGroups: { id: string; name: string; semesterNumber: number }[];
  initialStep: number;
};

const COMMON_BRANCHES = [
  { name: "Computer Science and Engineering", code: "CSE" },
  { name: "Electronics and Communication Engineering", code: "ECE" },
  { name: "Mechanical Engineering", code: "MECH" },
  { name: "Information Technology", code: "IT" },
  { name: "Civil Engineering", code: "CIVIL" },
  { name: "Electrical and Electronics Engineering", code: "EEE" },
  { name: "Artificial Intelligence and Data Science", code: "AIDS" },
];

export function OnboardingWizard({ initial }: { initial: OnboardingInitialData }) {
  const [step, setStep] = useState(initial.initialStep);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step 1: Branches
  const [branches, setBranches] = useState<Array<{ name: string; code: string }>>(
    initial.departments.length > 0
      ? initial.departments.map((d) => ({ name: d.name, code: d.code }))
      : [
          { name: "Computer Science and Engineering", code: "CSE" },
          { name: "Electronics and Communication", code: "ECE" },
        ],
  );

  // Step 2: Academic Year
  const [ayLabel, setAyLabel] = useState(
    initial.academicYears[0]?.label ||
      `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
  );
  const [ayStartsOn, setAyStartsOn] = useState(
    initial.academicYears[0]?.startsOn || `${new Date().getFullYear()}-08-01`,
  );
  const [ayEndsOn, setAyEndsOn] = useState(
    initial.academicYears[0]?.endsOn || `${new Date().getFullYear() + 1}-05-31`,
  );
  const [semestersCount, setSemestersCount] = useState(8);

  // Step 3: Teachers and Students
  const [teachers, setTeachers] = useState<Array<{ email: string; departmentId?: string }>>([
    { email: "", departmentId: "" },
  ]);
  const [csvText, setCsvText] = useState("");
  const [parsedStudentCount, setParsedStudentCount] = useState(0);

  // Step 4: First Course & Class
  const [courseCode, setCourseCode] = useState("CS201");
  const [courseTitle, setCourseTitle] = useState("Data Structures and Algorithms");
  const [selectedBranchId, setSelectedBranchId] = useState(initial.departments[0]?.id || "");
  const [semesterNumber, setSemesterNumber] = useState(3);
  const [section, setSection] = useState("A");
  const [className, setClassName] = useState("CSE · Semester 3 · Section A");

  const stepsList = [
    { num: 1, title: "Branches", icon: Building },
    { num: 2, title: "Academic Year", icon: Calendar },
    { num: 3, title: "People", icon: Users },
    { num: 4, title: "Course & Class", icon: BookOpen },
    { num: 5, title: "Complete", icon: Sparkles },
  ];

  // Helper to handle adding common branch preset
  const addPresetBranch = (preset: { name: string; code: string }) => {
    if (!branches.some((b) => b.code.toUpperCase() === preset.code.toUpperCase())) {
      setBranches([...branches, preset]);
    }
  };

  // Step 1 Submit
  const handleSaveBranches = async () => {
    setError(null);
    setLoading(true);
    const valid = branches.filter((b) => b.name.trim() && b.code.trim());
    if (valid.length === 0) {
      setError("Please add at least one branch with a name and code.");
      setLoading(false);
      return;
    }
    const res = await saveBranchesAction(valid);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
    } else {
      setStep(2);
    }
  };

  // Step 2 Submit
  const handleSaveAcademicYear = async () => {
    setError(null);
    setLoading(true);
    const fd = new FormData();
    fd.append("label", ayLabel);
    fd.append("startsOn", ayStartsOn);
    fd.append("endsOn", ayEndsOn);
    fd.append("semesterCount", String(semestersCount));
    const res = await saveAcademicYearAction(fd);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
    } else {
      setStep(3);
    }
  };

  // Step 3 Parse and Submit
  const parseStudents = (text: string) => {
    const lines = text.split("\n").filter((l) => l.trim().length > 0);
    const parsed = [];
    for (const line of lines) {
      const parts = line.split(",").map((p) => p.trim());
      if (parts[0] && parts[0].includes("@")) {
        parsed.push({ email: parts[0], name: parts[1] || parts[0].split("@")[0] });
      } else if (parts[1] && parts[1].includes("@")) {
        parsed.push({ name: parts[0], email: parts[1], rollNumber: parts[2] });
      }
    }
    return parsed;
  };

  const handleInviteMembers = async () => {
    setError(null);
    setLoading(true);
    const validTeachers = teachers.filter((t) => t.email.trim().includes("@"));
    const validStudents = parseStudents(csvText);

    const res = await inviteMembersAction({
      teachers: validTeachers,
      students: validStudents,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
    } else {
      setStep(4);
    }
  };

  // Step 4 Submit
  const handleSaveCourseAndClass = async () => {
    setError(null);
    setLoading(true);
    const fd = new FormData();
    fd.append("courseCode", courseCode);
    fd.append("courseTitle", courseTitle);
    fd.append("departmentId", selectedBranchId || initial.departments[0]?.id || "");
    fd.append("semesterNumber", String(semesterNumber));
    fd.append("section", section);
    fd.append("className", className);

    const res = await saveFirstCourseAndClassAction(fd);
    setLoading(false);
    if (!res.ok) {
      setError(res.error);
    } else {
      setStep(5);
    }
  };

  return (
    <div className="mx-auto max-w-3xl pb-24">
      {/* Wizard Step Progress Header */}
      <nav aria-label="Onboarding Progress" className="mb-8">
        <ol className="flex items-center justify-between border-b border-border pb-4">
          {stepsList.map((s) => {
            const isDone = s.num < step;
            const isCurrent = s.num === step;
            const Icon = s.icon;
            return (
              <li
                key={s.num}
                className={`flex items-center gap-2 text-sm font-medium transition ${
                  isCurrent
                    ? "text-primary font-semibold"
                    : isDone
                      ? "text-muted-foreground hover:text-foreground cursor-pointer"
                      : "text-muted-foreground/50 cursor-not-allowed"
                }`}
                onClick={() => isDone && setStep(s.num)}
              >
                <div
                  className={`flex size-7 items-center justify-center rounded-full text-xs ${
                    isDone
                      ? "bg-primary text-primary-foreground"
                      : isCurrent
                        ? "border-2 border-primary text-primary"
                        : "border border-border text-muted-foreground"
                  }`}
                >
                  {isDone ? <CheckCircle2 className="size-4" /> : s.num}
                </div>
                <span className="hidden sm:inline">{s.title}</span>
              </li>
            );
          })}
        </ol>
      </nav>

      {error && (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Step 1: Branches (Departments) */}
      {step === 1 && (
        <Card className="p-6 md:p-8">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Configure Your College Branches</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Branches (departments) organise your faculty, degree programmes, and student cohorts.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              College Branches
            </label>
            {branches.map((b, idx) => (
              <div key={idx} className="flex items-center gap-3">
                <Input
                  placeholder="Code (e.g. CSE)"
                  value={b.code}
                  className="w-28 uppercase font-mono"
                  onChange={(e) => {
                    const copy = [...branches];
                    copy[idx].code = e.target.value.toUpperCase();
                    setBranches(copy);
                  }}
                />
                <Input
                  placeholder="Branch Name (e.g. Computer Science and Engineering)"
                  value={b.name}
                  className="flex-1"
                  onChange={(e) => {
                    const copy = [...branches];
                    copy[idx].name = e.target.value;
                    setBranches(copy);
                  }}
                />
                {branches.length > 1 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => setBranches(branches.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setBranches([...branches, { name: "", code: "" }])}
            >
              <Plus className="mr-1 size-3.5" /> Add another branch
            </Button>
          </div>

          <div className="mt-6 rounded-xl bg-muted/40 p-4 border border-border">
            <p className="text-xs font-medium text-muted-foreground mb-2">Quick presets (click to add):</p>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_BRANCHES.map((preset) => (
                <button
                  key={preset.code}
                  type="button"
                  onClick={() => addPresetBranch(preset)}
                  className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-foreground transition hover:border-primary hover:text-primary"
                >
                  + {preset.code}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-8 flex justify-end gap-3 border-t border-border pt-5">
            <Button onClick={handleSaveBranches} disabled={loading} size="lg" className="px-6">
              {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save & Next: Academic Year <ArrowRight className="ml-1 size-4" />
            </Button>
          </div>
        </Card>
      )}

      {/* Step 2: Academic Year & Semesters */}
      {step === 2 && (
        <Card className="p-6 md:p-8">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Set Up Academic Year & Semesters</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Define the current academic cycle and how many semesters your degree programmes include.
            </p>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Academic Year Label
              </label>
              <Input
                value={ayLabel}
                onChange={(e) => setAyLabel(e.target.value)}
                placeholder="2025-2026"
                className="mt-1.5 h-10 font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Term Starts On
              </label>
              <Input
                type="date"
                value={ayStartsOn}
                onChange={(e) => setAyStartsOn(e.target.value)}
                className="mt-1.5 h-10"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Term Ends On
              </label>
              <Input
                type="date"
                value={ayEndsOn}
                onChange={(e) => setAyEndsOn(e.target.value)}
                className="mt-1.5 h-10"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Number of Semesters to Generate
              </label>
              <div className="mt-2 flex gap-3">
                {[4, 6, 8, 10].map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setSemestersCount(count)}
                    className={`flex-1 rounded-xl border p-3 text-center text-sm font-medium transition ${
                      semestersCount === count
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-card text-muted-foreground hover:border-foreground"
                    }`}
                  >
                    {count} Semesters
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Creates Semester 1 through Semester {semestersCount} with auto-numbered sequences.
              </p>
            </div>
          </div>

          <div className="mt-8 flex justify-between border-t border-border pt-5">
            <Button variant="ghost" onClick={() => setStep(1)} disabled={loading}>
              <ArrowLeft className="mr-1 size-4" /> Back
            </Button>
            <Button onClick={handleSaveAcademicYear} disabled={loading} size="lg" className="px-6">
              {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save & Next: Invite People <ArrowRight className="ml-1 size-4" />
            </Button>
          </div>
        </Card>
      )}

      {/* Step 3: Invite Teachers & Import Students CSV */}
      {step === 3 && (
        <Card className="p-6 md:p-8">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Invite Teachers & Import Students</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Send email invites to faculty. Students can be invited now or imported in bulk via CSV.
            </p>
          </div>

          <div className="mt-6 space-y-6">
            {/* Faculty Invitations */}
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Invite Faculty Members
              </label>
              <p className="text-xs text-muted-foreground mb-3">
                They will receive an invitation email with a one-click join link.
              </p>
              <div className="space-y-2">
                {teachers.map((t, idx) => (
                  <div key={idx} className="flex gap-2">
                    <Input
                      type="email"
                      placeholder="teacher@college.edu"
                      value={t.email}
                      className="flex-1"
                      onChange={(e) => {
                        const copy = [...teachers];
                        copy[idx].email = e.target.value;
                        setTeachers(copy);
                      }}
                    />
                    {teachers.length > 1 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setTeachers(teachers.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={() => setTeachers([...teachers, { email: "", departmentId: "" }])}
              >
                <Plus className="mr-1 size-3.5" /> Add teacher email
              </Button>
            </div>

            {/* Students Import */}
            <div className="border-t border-border pt-6">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Import Students CSV
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Format: <code className="font-mono text-foreground">name, email, rollNumber</code> or one email per line.
                  </p>
                </div>
                <span className="text-xs font-mono text-muted-foreground">
                  {parsedStudentCount > 0 ? `${parsedStudentCount} students recognized` : "Optional"}
                </span>
              </div>

              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setParsedStudentCount(parseStudents(e.target.value).length);
                }}
                placeholder="Aarav Patel, aarav@student.edu, 21CS001&#10;Diya Nair, diya@student.edu, 21CS002"
                className="mt-2 w-full rounded-xl border border-input bg-card p-3 font-mono text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          <div className="mt-8 flex justify-between border-t border-border pt-5">
            <Button variant="ghost" onClick={() => setStep(2)} disabled={loading}>
              <ArrowLeft className="mr-1 size-4" /> Back
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setStep(4)}>
                Skip for now
              </Button>
              <Button onClick={handleInviteMembers} disabled={loading} size="lg" className="px-6">
                {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
                Continue to Course Setup <ArrowRight className="ml-1 size-4" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* Step 4: First Course & Class */}
      {step === 4 && (
        <Card className="p-6 md:p-8">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Create First Course & Class Division</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Link your first course to a student section so teachers can start capturing lectures right away.
            </p>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Course Code
              </label>
              <Input
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value.toUpperCase())}
                placeholder="CS201"
                className="mt-1.5 h-10 font-mono uppercase"
              />
            </div>
            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Course Title
              </label>
              <Input
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="Data Structures and Algorithms"
                className="mt-1.5 h-10"
              />
            </div>

            <div>
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Branch (Department)
              </label>
              <select
                value={selectedBranchId}
                onChange={(e) => setSelectedBranchId(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-md border border-input bg-card px-3 text-sm shadow-xs focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {initial.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Semester
                </label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={semesterNumber}
                  onChange={(e) => setSemesterNumber(Number(e.target.value))}
                  className="mt-1.5 h-10"
                />
              </div>
              <div>
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Section
                </label>
                <Input
                  value={section}
                  onChange={(e) => setSection(e.target.value.toUpperCase())}
                  className="mt-1.5 h-10 uppercase font-mono"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Class Display Name
              </label>
              <Input
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                placeholder="CSE · Semester 3 · Section A"
                className="mt-1.5 h-10"
              />
            </div>
          </div>

          <div className="mt-8 flex justify-between border-t border-border pt-5">
            <Button variant="ghost" onClick={() => setStep(3)} disabled={loading}>
              <ArrowLeft className="mr-1 size-4" /> Back
            </Button>
            <Button onClick={handleSaveCourseAndClass} disabled={loading} size="lg" className="px-6">
              {loading && <Loader2 className="mr-2 size-4 animate-spin" />}
              Save & Complete Setup <ArrowRight className="ml-1 size-4" />
            </Button>
          </div>
        </Card>
      )}

      {/* Step 5: Complete */}
      {step === 5 && (
        <Card className="p-8 text-center md:p-12">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CheckCircle2 className="size-8" />
          </div>

          <h2 className="mt-4 text-2xl font-bold tracking-tight">Onboarding Completed!</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            {initial.institution.name} is now set up and ready. Your 14-day Pro trial is active with full access to
            all AI lecture capture and study features.
          </p>

          <div className="mx-auto mt-8 max-w-sm rounded-2xl border border-border bg-muted/40 p-5 text-left text-xs space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Branches configured:</span>
              <span className="font-semibold">{branches.length || initial.departments.length}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Academic Cycle:</span>
              <span className="font-semibold">{ayLabel}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">First Course:</span>
              <span className="font-semibold">{courseCode}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Subscription status:</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">14-Day Pro Trial Active</span>
            </div>
          </div>

          <div className="mt-8 flex justify-center gap-3">
            <Button onClick={() => finishOnboardingAction()} size="lg" className="h-11 px-8 text-base font-semibold">
              Go to Admin Dashboard <ArrowRight className="ml-1.5 size-4" />
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
