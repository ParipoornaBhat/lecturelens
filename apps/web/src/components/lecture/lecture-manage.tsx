"use client";

import { Loader2, MoreHorizontal, PenLine, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/forms/action-form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/api";
import { LECTURE_LANGUAGES } from "@/lib/validation/lecture";

export type ManagedLecture = {
  id: string;
  title: string;
  topic: string | null;
  status: string;
  unitId: string | null;
  language: string;
  objectives: string[];
};

/** Edit details / delete for a lecture (used on the lecture page and in lists). */
export function LectureManageMenu({ lecture, units, compact, afterDelete }: { lecture: ManagedLecture; units: { id: string; title: string }[]; compact?: boolean; afterDelete?: string }) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: lecture.title, topic: lecture.topic ?? "", unitId: lecture.unitId ?? "", language: lecture.language, objectives: lecture.objectives.join("\n") });
  const locked = lecture.status === "published";
  const blockedDelete = ["live", "paused", "processing", "published"].includes(lecture.status);

  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/lectures/${lecture.id}/meta`, {
        method: "PATCH",
        json: {
          title: form.title,
          topic: form.topic.trim() || null,
          unitId: form.unitId || null,
          language: form.language,
          objectives: form.objectives.split("\n").map((s) => s.trim()).filter(Boolean),
        },
      });
      toast.success("Lecture updated");
      setEditOpen(false);
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/lectures/${lecture.id}`, { method: "DELETE" });
      toast.success("Lecture deleted");
      setDeleteOpen(false);
      if (afterDelete) router.push(afterDelete);
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant={compact ? "ghost" : "outline"} size={compact ? "icon-sm" : "icon-lg"} aria-label="Lecture actions" onClick={(e) => e.stopPropagation()} />}>
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={() => setEditOpen(true)} disabled={locked}><PenLine /> Edit details</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}><Trash2 /> Delete lecture…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit lecture details</DialogTitle>
            <DialogDescription>Used for the student email, notes header and reports.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-1.5"><Label htmlFor="lm-title">Title</Label><Input id="lm-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="lm-topic">Topic</Label><Input id="lm-topic" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="lm-unit">Unit</Label>
                <NativeSelect id="lm-unit" value={form.unitId} onChange={(e) => setForm({ ...form, unitId: e.target.value })}>
                  <option value="">Not linked</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
                </NativeSelect>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="lm-lang">Language</Label>
                <NativeSelect id="lm-lang" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}>
                  {Object.entries(LECTURE_LANGUAGES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </NativeSelect>
              </div>
            </div>
            <div className="grid gap-1.5"><Label htmlFor="lm-obj">Learning objectives (one per line)</Label><Textarea id="lm-obj" rows={4} value={form.objectives} onChange={(e) => setForm({ ...form, objectives: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={save} disabled={busy || form.title.trim().length < 3}>{busy && <Loader2 className="animate-spin" />} Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{lecture.title}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {blockedDelete
                ? lecture.status === "published"
                  ? "Students can currently see this lecture. Unpublish it from the review page first."
                  : "This lecture is still recording or processing. End it and wait for processing first."
                : "It disappears from course pages, lists and reports. Captured audio and board data are kept until your institution's retention period ends."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy || blockedDelete} onClick={(e) => { e.preventDefault(); void remove(); }}>
              {busy && <Loader2 className="animate-spin" />} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
