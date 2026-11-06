import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, updatedAt } from "./_helpers";
import { courseStaffRole, enrollmentStatus, offeringStatus } from "./enums";
import { departments, institutions, programmes, semesters, users } from "./identity";

export const courses = pgTable(
  "courses",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
    programmeId: uuid("programme_id").references(() => programmes.id, { onDelete: "set null" }),
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    credits: integer("credits"),
    createdById: uuid("created_by_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("courses_inst_code_uq").on(t.institutionId, t.code),
    index("courses_programme_idx").on(t.programmeId),
  ],
);

/** A subject is an optional subdivision of a course (e.g. theory vs. lab). */
export const subjects = pgTable(
  "subjects",
  {
    id: id(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    code: text("code"),
    createdAt: createdAt(),
  },
  (t) => [index("subjects_course_idx").on(t.courseId)],
);

export const learningOutcomes = pgTable(
  "learning_outcomes",
  {
    id: id(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    description: text("description").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [uniqueIndex("outcomes_course_code_uq").on(t.courseId, t.code)],
);

export const courseUnits = pgTable(
  "course_units",
  {
    id: id(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("units_course_idx").on(t.courseId, t.position)],
);

/** A course taught in a given semester/section. Faculty and students are mapped to offerings. */
export const courseOfferings = pgTable(
  "course_offerings",
  {
    id: id(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    semesterId: uuid("semester_id")
      .notNull()
      .references(() => semesters.id, { onDelete: "restrict" }),
    section: text("section").notNull().default("A"),
    status: offeringStatus("status").notNull().default("active"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("offerings_course_sem_section_uq").on(t.courseId, t.semesterId, t.section),
    index("offerings_semester_idx").on(t.semesterId),
  ],
);

export const courseFaculty = pgTable(
  "course_faculty",
  {
    id: id(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: courseStaffRole("role").notNull().default("faculty"),
    /** Explicit grants for teaching assistants. Lead/faculty always have these. */
    canReviewNotes: boolean("can_review_notes").notNull().default(false),
    canReviewQuizzes: boolean("can_review_quizzes").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("course_faculty_offering_user_uq").on(t.offeringId, t.userId),
    index("course_faculty_user_idx").on(t.userId),
  ],
);

export const courseEnrollments = pgTable(
  "course_enrollments",
  {
    id: id(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: enrollmentStatus("status").notNull().default("active"),
    enrolledAt: createdAt(),
  },
  (t) => [
    uniqueIndex("enrollments_offering_user_uq").on(t.offeringId, t.userId),
    index("enrollments_user_idx").on(t.userId),
  ],
);
