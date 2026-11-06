import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, ts, updatedAt } from "./_helpers";
import { departments, institutions, users } from "./identity";
import { classGroups } from "./classes";
import { flashcards } from "./content";

/**
 * Invitations sent to new teachers, staff or students.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    roleKey: text("role_key").notNull(),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    classGroupId: uuid("class_group_id").references(() => classGroups.id, { onDelete: "set null" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
    invitedById: uuid("invited_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("invitations_token_hash_uq").on(t.tokenHash),
    index("invitations_inst_email_idx").on(t.institutionId, sql`lower(${t.email})`),
  ],
);

/**
 * Linked OAuth accounts (e.g. Google Sign-In).
 */
export const oauthAccounts = pgTable(
  "oauth_accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("oauth_accounts_provider_acc_uq").on(t.provider, t.providerAccountId),
    index("oauth_accounts_user_idx").on(t.userId),
  ],
);

/**
 * Pricing plans (Free, Pro, Campus).
 */
export const plans = pgTable(
  "plans",
  {
    id: id(),
    key: text("key").notNull().unique(), // free | pro | campus
    name: text("name").notNull(),
    priceInrPaise: integer("price_inr_paise").notNull().default(0),
    interval: text("interval").notNull().default("month"), // month | year
    seatLimit: integer("seat_limit").notNull().default(50),
    aiMinutesLimit: integer("ai_minutes_limit").notNull().default(300),
    features: jsonb("features").$type<string[]>().default([]),
    razorpayPlanId: text("razorpay_plan_id"),
    isPublic: boolean("is_public").notNull().default(true),
    createdAt: createdAt(),
  },
);

/**
 * Institution billing subscriptions managed via Razorpay.
 */
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    planKey: text("plan_key").notNull(),
    razorpaySubscriptionId: text("razorpay_subscription_id"),
    status: text("status").notNull().default("active"), // trialing | active | past_due | cancelled | paused
    currentPeriodEnd: ts("current_period_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("subscriptions_inst_idx").on(t.institutionId),
    index("subscriptions_rp_sub_idx").on(t.razorpaySubscriptionId),
  ],
);

/**
 * Invoices and payment receipts.
 */
export const invoices = pgTable(
  "invoices",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    razorpayPaymentId: text("razorpay_payment_id"),
    amountPaise: integer("amount_paise").notNull(),
    gstPaise: integer("gst_paise").notNull().default(0),
    status: text("status").notNull().default("paid"), // paid | pending | failed
    issuedAt: ts("issued_at").notNull().defaultNow(),
    pdfAssetId: uuid("pdf_asset_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("invoices_inst_idx").on(t.institutionId),
    index("invoices_rp_payment_idx").on(t.razorpayPaymentId),
  ],
);

/**
 * Monthly usage meters per institution.
 */
export const usageCounters = pgTable(
  "usage_counters",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    month: text("month").notNull(), // 'YYYY-MM'
    audioSeconds: integer("audio_seconds").notNull().default(0),
    aiRuns: integer("ai_runs").notNull().default(0),
    ocrPages: integer("ocr_pages").notNull().default(0),
    storageBytes: bigint("storage_bytes", { mode: "number" }).notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("usage_counters_inst_month_uq").on(t.institutionId, t.month),
  ],
);

/**
 * Sales and demo inquiry contact leads.
 */
export const contactLeads = pgTable(
  "contact_leads",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    college: text("college"),
    message: text("message").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("contact_leads_email_idx").on(t.email),
    index("contact_leads_created_idx").on(t.createdAt),
  ],
);

/**
 * Spaced repetition review history for flashcards (FSRS).
 */
export const flashcardReviews = pgTable(
  "flashcard_reviews",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    flashcardId: uuid("flashcard_id")
      .notNull()
      .references(() => flashcards.id, { onDelete: "cascade" }),
    state: jsonb("state").notNull(), // FSRS card state
    dueAt: ts("due_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("flashcard_reviews_user_card_uq").on(t.userId, t.flashcardId),
    index("flashcard_reviews_user_due_idx").on(t.userId, t.dueAt),
  ],
);
