"use client";

import { Check, Loader2, PenLine, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/api";

type Aids = { flashcards: { id: string; front: string; back: string }[]; glossary: { id: string; term: string; definition: string }[] };

/** Edit flashcards and glossary terms before sending. */
export function AidsTab({ lectureId, aids, canEdit }: { lectureId: string; aids: Aids; canEdit: boolean }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">Flashcards · {aids.flashcards.length}</h2>
        <div className="grid gap-2">
          {aids.flashcards.map((c) => <AidRow key={c.id} lectureId={lectureId} kind="flashcard" id={c.id} a={c.front} b={c.back} canEdit={canEdit} />)}
          {canEdit && <AidRow lectureId={lectureId} kind="flashcard" a="" b="" canEdit isNew />}
          {aids.flashcards.length === 0 && !canEdit && <p className="text-sm text-muted-foreground">No flashcards.</p>}
        </div>
      </section>
      <section>
        <h2 className="mb-3 text-sm font-semibold tracking-wide text-muted-foreground uppercase">Glossary · {aids.glossary.length}</h2>
        <div className="grid gap-2">
          {aids.glossary.map((t) => <AidRow key={t.id} lectureId={lectureId} kind="glossary" id={t.id} a={t.term} b={t.definition} canEdit={canEdit} />)}
          {canEdit && <AidRow lectureId={lectureId} kind="glossary" a="" b="" canEdit isNew />}
          {aids.glossary.length === 0 && !canEdit && <p className="text-sm text-muted-foreground">No glossary terms.</p>}
        </div>
      </section>
    </div>
  );
}

function AidRow({ lectureId, kind, id, a, b, canEdit, isNew }: { lectureId: string; kind: "flashcard" | "glossary"; id?: string; a: string; b: string; canEdit: boolean; isNew?: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [va, setA] = useState(a);
  const [vb, setB] = useState(b);
  const [busy, setBusy] = useState(false);
  const labels = kind === "flashcard" ? ["Front (question)", "Back (answer)"] : ["Term", "Definition"];

  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/lectures/${lectureId}/aids`, { method: "POST", json: kind === "flashcard" ? { kind, id, front: va, back: vb } : { kind, id, term: va, definition: vb } });
      setEditing(false);
      if (isNew) { setA(""); setB(""); }
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/api/lectures/${lectureId}/aids?kind=${kind}&itemId=${id}`, { method: "DELETE" });
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  if (isNew && !editing) {
    return <Button variant="outline" size="sm" className="justify-start" onClick={() => setEditing(true)}><Plus /> Add {kind === "flashcard" ? "flashcard" : "term"}</Button>;
  }
  if (editing) {
    return (
      <div className="grid gap-2 rounded-xl border bg-card p-3">
        <Input value={va} onChange={(e) => setA(e.target.value)} placeholder={labels[0]} aria-label={labels[0]} />
        <Textarea value={vb} onChange={(e) => setB(e.target.value)} placeholder={labels[1]} aria-label={labels[1]} rows={2} />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setA(a); setB(b); }}>Cancel</Button>
          <Button size="sm" onClick={save} disabled={busy || !va.trim() || !vb.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Check />} Save</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="group flex items-start gap-3 rounded-xl border bg-card p-3 text-sm">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{a}</p>
        <p className="mt-0.5 text-muted-foreground">{b}</p>
      </div>
      {canEdit && (
        <div className="flex shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Button size="icon-xs" variant="ghost" onClick={() => setEditing(true)} aria-label="Edit"><PenLine /></Button>
          <Button size="icon-xs" variant="ghost" onClick={remove} aria-label="Delete"><Trash2 /></Button>
        </div>
      )}
    </div>
  );
}
