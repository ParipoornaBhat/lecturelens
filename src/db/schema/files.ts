import { bigint, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, ts } from "./_helpers";
import { fileKind } from "./enums";
import { institutions, users } from "./identity";

/**
 * Metadata for every binary kept in object storage. Binaries never live in Postgres.
 * Access always goes through an authorization check and a short-lived signed URL.
 */
export const fileAssets = pgTable(
  "file_assets",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    /** Owning lecture (if any) – used for course-scoped access checks. */
    lectureSessionId: uuid("lecture_session_id"),
    kind: fileKind("kind").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    contentType: text("content_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256"),
    originalName: text("original_name"),
    uploadedById: uuid("uploaded_by_id").references(() => users.id, { onDelete: "set null" }),
    retainUntil: ts("retain_until"),
    deletedAt: ts("deleted_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("file_assets_lecture_idx").on(t.lectureSessionId, t.kind),
    index("file_assets_inst_idx").on(t.institutionId),
  ],
);
