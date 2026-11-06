import { index, integer, pgTable, primaryKey, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { courseOfferings } from "./academic";
import { createdAt, id, updatedAt } from "./_helpers";
import { academicYears, departments, institutions, programmes, users } from "./identity";

/**
 * A class (division / section) of students: Branch → Semester → Section, e.g. "CSE · Sem 3 · A".
 * Students belong to classes; linking a class to a course offering enrolls every member, and
 * students added later are enrolled automatically.
 */
export const classGroups = pgTable(
  "class_groups",
  {
    id: id(),
    institutionId: uuid("institution_id")
      .notNull()
      .references(() => institutions.id, { onDelete: "cascade" }),
    /** The branch (department), e.g. CSE, ECE, MECH. */
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    programmeId: uuid("programme_id").references(() => programmes.id, { onDelete: "set null" }),
    academicYearId: uuid("academic_year_id").references(() => academicYears.id, { onDelete: "set null" }),
    semesterNumber: integer("semester_number").notNull(),
    section: text("section").notNull().default("A"),
    name: text("name").notNull(),
    /** Optional class teacher / mentor. */
    advisorId: uuid("advisor_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("class_groups_dept_year_sem_section_uq").on(t.departmentId, t.academicYearId, t.semesterNumber, t.section),
    index("class_groups_institution_idx").on(t.institutionId),
  ],
);

export const classGroupMembers = pgTable(
  "class_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => classGroups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    addedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("class_group_members_user_idx").on(t.userId)],
);

/** Course offerings a class takes. */
export const classGroupOfferings = pgTable(
  "class_group_offerings",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => classGroups.id, { onDelete: "cascade" }),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    linkedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.offeringId] }), index("class_group_offerings_offering_idx").on(t.offeringId)],
);
