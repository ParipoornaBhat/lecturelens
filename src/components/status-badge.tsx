import { cn } from "cn";

const LECTURE: Record<string, { label: string; className: string; dot?: string }> = {
  draft: { label: "Scheduled", className: "bg-muted text-muted-foreground" },
  live: { label: "Recording", className: "bg-recording/12 text-recording", dot: "bg-recording animate-rec" },
  paused: { label: "Paused", className: "bg-warning/20 text-warning-foreground dark:text-warning", dot: "bg-warning" },
  ended: { label: "Captured", className: "bg-info/12 text-info" },
  processing: { label: "Processing", className: "bg-info/12 text-info", dot: "bg-info animate-rec" },
  ready: { label: "Ready for review", className: "bg-accent text-accent-foreground" },
  published: { label: "Published", className: "bg-success/12 text-success" },
  archived: { label: "Archived", className: "bg-muted text-muted-foreground" },
};

const GENERIC: Record<string, string> = {
  active: "bg-success/12 text-success",
  invited: "bg-info/12 text-info",
  suspended: "bg-destructive/10 text-destructive",
  archived: "bg-muted text-muted-foreground",
  received: "bg-muted text-muted-foreground",
  transcribing: "bg-info/12 text-info",
  transcribed: "bg-success/12 text-success",
  failed: "bg-destructive/10 text-destructive",
  ready: "bg-success/12 text-success",
  processing: "bg-info/12 text-info",
};

export function LectureStatusBadge({ status, className }: { status: string; className?: string }) {
  const s = LECTURE[status] ?? { label: status, className: "bg-muted text-muted-foreground" };
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", s.className, className)}>
      {s.dot && <span className={cn("size-1.5 rounded-full", s.dot)} />}
      {s.label}
    </span>
  );
}

export function StatusPill({ status, label, className }: { status: string; label?: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize",
        GENERIC[status] ?? "bg-muted text-muted-foreground",
        className,
      )}
    >
      {label ?? status.replace(/_/g, " ")}
    </span>
  );
}
