import "server-only";
import { db, type Tx } from "@lecturelens/db";
import { auditLogs } from "@lecturelens/db/schema";
import { createLogger } from "./logging";

const log = createLogger("audit");

export type AuditEntry = {
  institutionId?: string | null;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

/** Append an audit record. Never throws â€“ auditing failures are logged, not surfaced to users. */
export async function audit(entry: AuditEntry, tx?: Tx) {
  try {
    await (tx ?? db).insert(auditLogs).values({
      institutionId: entry.institutionId ?? null,
      actorId: entry.actorId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata,
      ip: entry.ip ?? null,
    });
  } catch (err) {
    if (tx) throw err; // inside a transaction the caller must know
    log.error("failed to write audit log", { err, action: entry.action });
  }
}
