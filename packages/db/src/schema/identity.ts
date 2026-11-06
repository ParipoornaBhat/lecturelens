import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_helpers";
import { institutionPlan, institutionStatus, userStatus } from "./enums";
import { classGroups } from "./classes";

export const institutions = pgTable("institutions", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  timezone: text("timezone").notNull().default("UTC"),
  plan: institutionPlan("plan").notNull().default("free"),
  status: institutionStatus("status").notNull().default("trial"),
  trialEndsAt: ts("trial_ends_at"),
  seatLimit: integer("seat_limit").notNull().default(50),
  aiMinutesLimit: integer("ai_minutes_limit").notNull().default(300),
  logoAssetId: uuid("logo_asset_id"),
  brandColor: text("brand_color"),
  gstin: text("gstin"),
  billingAddress: jsonb("billing_address").$type<{
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  }>(),
  requireHodApproval: boolean("require_hod_approval").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const departments = pgTable(
  "departments",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("departments_inst_code_uq").on(t.institutionId, t.code)],
);

export const programmes = pgTable(
  "programmes",
  {
    id: id(),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code").notNull(),
    level: text("level").notNull().default("undergraduate"),
    durationYears: integer("duration_years"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("programmes_dept_code_uq").on(t.departmentId, t.code)],
);

export const academicYears = pgTable(
  "academic_years",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("academic_years_inst_label_uq").on(t.institutionId, t.label)],
);

export const semesters = pgTable(
  "semesters",
  {
    id: id(),
    academicYearId: uuid("academic_year_id")
      .notNull()
      .references(() => academicYears.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    number: integer("number").notNull(),
    startsOn: date("starts_on"),
    endsOn: date("ends_on"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("semesters_year_number_uq").on(t.academicYearId, t.number)],
);

export const users = pgTable(
  "users",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    passwordHash: text("password_hash"),
    status: userStatus("status").notNull().default("active"),
    lastLoginAt: ts("last_login_at"),
    passwordChangedAt: ts("password_changed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("users_email_uq").on(sql`lower(${t.email})`),
    index("users_institution_idx").on(t.institutionId),
  ],
);

export const userProfiles = pgTable("user_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  displayName: text("display_name").notNull(),
  title: text("title"),
  avatarAssetId: uuid("avatar_asset_id"),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  programmeId: uuid("programme_id").references(() => programmes.id, { onDelete: "set null" }),
  classGroupId: uuid("class_group_id").references((): AnyPgColumn => classGroups.id, { onDelete: "set null" }),
  rollNumber: text("roll_number"),
  updatedAt: updatedAt(),
});

export const roles = pgTable("roles", {
  id: id(),
  /** Stable identifier. System roles: admin | faculty | ta | student | hod; custom roles use generated slugs. */
  key: text("key").notNull().unique(),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: createdAt(),
  name: text("name").notNull(),
  description: text("description"),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permission] })],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    grantedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] }), index("user_roles_role_idx").on(t.roleId)],
);

/** Server-side sessions. `id` is the SHA-256 of the cookie token, so a DB leak does not leak live tokens. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    /** Set when an administrator is viewing the portal as this user ("View as"). Such sessions are read-only. */
    impersonatorId: uuid("impersonator_id").references((): AnyPgColumn => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: text("id").primaryKey(), // SHA-256 of the emailed token
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: ts("expires_at").notNull(),
    usedAt: ts("used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("password_reset_user_idx").on(t.userId)],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: id(),
    email: text("email").notNull(),
    ip: text("ip"),
    success: boolean("success").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("login_attempts_email_idx").on(t.email, t.createdAt),
    index("login_attempts_ip_idx").on(t.ip, t.createdAt),
  ],
);
