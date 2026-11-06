import { BookA, BookOpen, FileText, Presentation, Search as SearchIcon, Waves } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, PageHeader, PageSkeleton } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatClock } from "@/lib/format";
import { requireUser } from "@/server/authz";
import { search, type SearchHit } from "@/server/services/search";

export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <Results searchParams={searchParams} />
    </Suspense>
  );
}

const META: Record<SearchHit["type"], { label: string; icon: typeof BookA }> = {
  lecture: { label: "Lecture", icon: Presentation },
  notes: { label: "Notes", icon: FileText },
  transcript: { label: "Transcript", icon: Waves },
  glossary: { label: "Glossary", icon: BookA },
  course: { label: "Course", icon: BookOpen },
};

/** Render ts_headline «highlights» safely (no HTML from the database). */
function Snippet({ text }: { text: string }) {
  const parts = text.replace(/[#*_`>|]/g, " ").split(/(«[^»]*»)/g);
  return (
    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
      {parts.map((p, i) => (p.startsWith("«") ? <mark key={i} className="rounded bg-warning/40 px-0.5 text-foreground">{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}
    </p>
  );
}

async function Results({ searchParams }: { searchParams: PageProps<"/search">["searchParams"] }) {
  const user = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  const hits = q ? await search(user, q, { limit: 80 }) : [];
  const shown = type ? hits.filter((h) => h.type === type) : hits;
  const isStudent = !user.permissions.includes("lectures.review") && !user.permissions.includes("courses.manage");
  const href = (h: SearchHit) => {
    if (h.type === "course") return isStudent ? `/student/courses/${h.id}` : `/faculty/courses/${h.id}`;
    if (isStudent) return `/student/lectures/${h.lectureId}`;
    if (h.type === "transcript") return `/faculty/lectures/${h.lectureId}/live`;
    if (h.type === "notes" || h.type === "glossary") return `/faculty/lectures/${h.lectureId}/review`;
    return `/faculty/lectures/${h.lectureId}`;
  };
  const counts = hits.reduce<Record<string, number>>((a, h) => ((a[h.type] = (a[h.type] ?? 0) + 1), a), {});

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Search" description={isStudent ? "Search your published lectures, notes and glossary." : "Search lectures, transcripts, notes, glossary and courses you have access to."} />
      <form className="mb-5 flex gap-2">
        <div className="relative flex-1">
          <SearchIcon className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} autoFocus placeholder='Try: binary search tree, "in-order successor", heap -sort' className="h-10 pl-9" />
        </div>
        <Button type="submit" className="h-10">Search</Button>
      </form>
      {q && hits.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          <Link href={`/search?q=${encodeURIComponent(q)}`} className={`rounded-full border px-3 py-1 text-xs ${!type ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted"}`}>All ({hits.length})</Link>
          {Object.entries(counts).map(([t, n]) => (
            <Link key={t} href={`/search?q=${encodeURIComponent(q)}&type=${t}`} className={`rounded-full border px-3 py-1 text-xs ${type === t ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted"}`}>
              {META[t as SearchHit["type"]].label} ({n})
            </Link>
          ))}
        </div>
      )}
      {!q ? (
        <EmptyState icon={SearchIcon} title="Search everything you teach or study" description="Use quotes for exact phrases and a minus sign to exclude words." />
      ) : shown.length === 0 ? (
        <EmptyState icon={SearchIcon} title={`No results for “${q}”`} description="Try fewer or different words." />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {shown.map((h) => {
            const M = META[h.type];
            return (
              <li key={`${h.type}-${h.id}`}>
                <Link href={href(h)} className="flex gap-3 px-5 py-3.5 hover:bg-muted/50">
                  <M.icon className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{h.title}</p>
                    <p className="text-xs text-muted-foreground">{M.label} · {h.context}{h.atMs != null ? ` · ${formatClock(h.atMs)}` : ""}</p>
                    <Snippet text={h.snippet} />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
