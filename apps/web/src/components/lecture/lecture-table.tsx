import { Presentation } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/layout/page";
import { LectureStatusBadge } from "@/components/status-badge";
import { formatDateTime, formatDuration } from "@/lib/format";
import { LectureManageMenu } from "./lecture-manage";

type Row = {
  id: string;
  title: string;
  topic: string | null;
  status: string;
  activeMs: number;
  startedAt: Date | null;
  scheduledAt: Date | null;
  createdAt: Date;
  courseCode: string;
  courseTitle: string;
  section: string;
  unitId?: string | null;
  language?: string;
  objectives?: string[];
  offeringId?: string;
  canManage?: boolean;
};

export function lectureHref(l: { id: string; status: string }) {
  return ["draft", "live", "paused"].includes(l.status) ? `/faculty/lectures/${l.id}/live` : `/faculty/lectures/${l.id}`;
}

export function LectureTable({ rows, showCourse = true, emptyAction, units = {} }: { rows: Row[]; showCourse?: boolean; emptyAction?: React.ReactNode; units?: Record<string, { id: string; title: string }[]> }) {
  if (!rows.length) {
    return <EmptyState icon={Presentation} title="No lectures found" description="Lectures you create will appear here." action={emptyAction} />;
  }
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <ul className="divide-y">
        {rows.map((l) => (
          <li key={l.id} className="flex items-center transition-colors hover:bg-muted/50">
            <Link href={lectureHref(l)} className="grid min-w-0 flex-1 grid-cols-[1fr_auto] items-center gap-4 py-3.5 pl-5 md:grid-cols-[1fr_180px_110px_140px]">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{l.title}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {showCourse && `${l.courseCode} · Section ${l.section} · `}
                  {l.topic ?? "No topic"}
                </p>
              </div>
              <span className="hidden text-xs text-muted-foreground md:block">{formatDateTime(l.startedAt ?? l.scheduledAt ?? l.createdAt)}</span>
              <span className="hidden text-xs text-muted-foreground tabular-nums md:block">{l.activeMs ? formatDuration(l.activeMs) : "—"}</span>
              <span className="justify-self-end"><LectureStatusBadge status={l.status} /></span>
            </Link>
            <span className="w-12 shrink-0 pr-2 text-right">
              {l.canManage && (
                <LectureManageMenu
                  compact
                  lecture={{ id: l.id, title: l.title, topic: l.topic, status: l.status, unitId: l.unitId ?? null, language: l.language ?? "en", objectives: l.objectives ?? [] }}
                  units={(l.offeringId && units[l.offeringId]) || []}
                />
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
