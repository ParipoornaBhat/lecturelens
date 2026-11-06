/**
 * Permission catalogue. Role → permission grants live in `role_permissions` (seeded from
 * DEFAULT_ROLE_PERMISSIONS and editable by administrators). Course-scoped checks
 * (is this faculty assigned to this offering? is this student enrolled?) are done
 * separately in `src/server/authz.ts` – a role permission alone never grants access
 * to another course's data.
 */
export const PERMISSIONS = {
  "admin.access": "Open the administration console",
  "institution.manage": "Manage departments, programmes, academic years and semesters",
  "users.manage": "Create, edit and suspend user accounts",
  "users.impersonate": "View the portal as another (non-admin) user, read-only, for support",
  "roles.manage": "Edit role permissions",
  "courses.manage": "Create and edit any course and offering",
  "courses.create": "Create courses (faculty)",
  "enrollments.manage": "Assign faculty and students to offerings",
  "settings.manage": "Configure institution-wide AI, storage and retention settings",
  "reports.view": "View institution usage reports",
  "audit.view": "View audit logs",
  "lectures.capture": "Start and capture lecture sessions for assigned courses",
  "lectures.review": "Review transcripts, notes and quizzes for assigned courses",
  "content.publish": "Publish and unpublish learning material",
  "analytics.course": "View course and quiz analytics",
  "learning.access": "Access published learning material for enrolled courses",
  "quizzes.attempt": "Attempt published quizzes",
} as const;

export type Permission = keyof typeof PERMISSIONS;
/** Built-in (system) roles. Institutions can add custom roles; their keys are plain strings. */
export type RoleKey = "admin" | "faculty" | "student" | "ta";
export const SYSTEM_ROLES: RoleKey[] = ["admin", "faculty", "ta", "student"];
export const isSystemRole = (k: string): k is RoleKey => (SYSTEM_ROLES as string[]).includes(k);

export const ROLE_META: Record<RoleKey, { name: string; description: string; home: string }> = {
  admin: {
    name: "Institution administrator",
    description: "Manages the institution structure, accounts, roles and settings.",
    home: "/admin",
  },
  faculty: {
    name: "Faculty",
    description: "Captures lectures and reviews, publishes and analyses learning material.",
    home: "/faculty",
  },
  ta: {
    name: "Teaching assistant",
    description: "Helps review content for courses where faculty grant access.",
    home: "/faculty",
  },
  student: {
    name: "Student",
    description: "Studies published material and attempts quizzes for enrolled courses.",
    home: "/student",
  },
};

export const DEFAULT_ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  admin: [
    "admin.access",
    "institution.manage",
    "users.manage",
    "users.impersonate",
    "roles.manage",
    "courses.manage",
    "courses.create",
    "enrollments.manage",
    "settings.manage",
    "reports.view",
    "audit.view",
  ],
  faculty: ["courses.create", "lectures.capture", "lectures.review", "content.publish", "analytics.course"],
  ta: ["lectures.review"],
  student: ["learning.access", "quizzes.attempt"],
};

/** Permissions that can never be removed from the admin role (prevents lock-out). */
export const LOCKED_ADMIN_PERMISSIONS: Permission[] = ["admin.access", "roles.manage", "users.manage"];

export function isPermission(value: string): value is Permission {
  return value in PERMISSIONS;
}

/** Highest-priority role decides the landing page; custom roles fall back to their permissions. */
export function homeFor(roles: string[], permissions: string[] = []): string {
  for (const r of ["admin", "faculty", "ta", "student"] as const) if (roles.includes(r)) return ROLE_META[r].home;
  if (permissions.includes("admin.access")) return "/admin";
  if (permissions.includes("lectures.capture") || permissions.includes("lectures.review")) return "/faculty";
  if (permissions.includes("learning.access")) return "/student";
  return "/settings";
}
