/**
 * Development seed. Wipes and recreates realistic sample data.
 *   pnpm db:seed
 * Refuses to run when NODE_ENV=production.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import { config } from "dotenv";
import { sql } from "drizzle-orm";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../..");

config({ path: path.join(rootDir, process.env.NODE_ENV === "test" ? ".env.test" : ".env"), quiet: true });

import { closeDb, db } from "./index";
import * as s from "./schema";

export const SEED_PASSWORD = "Lecture123!";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;
const PARAMS = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize("NFKC"), salt, 64, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

type RoleKey = "admin" | "hod" | "faculty" | "ta" | "student";

const ROLE_META: Record<RoleKey, { name: string; description: string; home: string }> = {
  admin: {
    name: "Institution administrator",
    description: "Manages the institution structure, accounts, roles, billing and settings.",
    home: "/admin",
  },
  hod: {
    name: "Head of Department",
    description: "Manages department branches, classes, faculty and reviews/approves lectures.",
    home: "/hod",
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

const DEFAULT_ROLE_PERMISSIONS: Record<RoleKey, string[]> = {
  admin: [
    "admin.access",
    "institution.manage",
    "classes.manage",
    "users.manage",
    "users.impersonate",
    "billing.manage",
    "roles.manage",
    "courses.manage",
    "courses.create",
    "enrollments.manage",
    "settings.manage",
    "reports.view",
    "audit.view",
    "lectures.approve",
  ],
  hod: [
    "classes.manage",
    "lectures.approve",
    "lectures.review",
    "reports.view",
    "analytics.course",
  ],
  faculty: ["courses.create", "lectures.capture", "lectures.review", "content.publish", "analytics.course"],
  ta: ["lectures.review"],
  student: ["learning.access", "quizzes.attempt"],
};

const STUDENTS = [
  "Aarav Patel", "Ananya Iyer", "Vihaan Reddy", "Diya Nair", "Arjun Mehta", "Ishita Rao", "Kabir Singh",
  "Meera Joshi", "Rohan Gupta", "Saanvi Kulkarni", "Aditya Menon", "Tara Bhat", "Nikhil Das", "Zara Khan",
  "Siddharth Pillai", "Riya Chatterjee", "Yash Agarwal", "Kavya Hegde", "Dev Malhotra", "Aisha Siddiqui",
];

const email = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@lecturelens.dev`;

export async function seed({ quiet = false } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed a production database.");
  const log = (...a: unknown[]) => !quiet && console.log(...a);

  // Wipe everything (order-independent thanks to CASCADE).
  const tables = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public' and tablename not like '__drizzle%'`,
  );
  if (tables.length) {
    await db.execute(sql.raw(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`));
  }

  const passwordHash = await hashPassword(SEED_PASSWORD);

  // 1. Seed Pricing Plans (Free, Pro, Campus)
  await db.insert(s.plans).values([
    {
      key: "free",
      name: "Free Trial",
      priceInrPaise: 0,
      interval: "month",
      seatLimit: 15,
      aiMinutesLimit: 120,
      features: ["Up to 15 students & teachers", "2 hours AI audio transcription/mo", "Basic summaries & quizzes", "Community support"],
      isPublic: true,
    },
    {
      key: "pro",
      name: "Department Pro",
      priceInrPaise: 499900, // ₹4,999/mo
      interval: "month",
      seatLimit: 150,
      aiMinutesLimit: 1800,
      features: ["Up to 150 students & faculty", "30 hours AI transcription/mo", "Smart board OCR & diagram reading", "FSRS Flashcards & spaced repetition", "HoD review & approval workflow", "Priority support"],
      razorpayPlanId: "plan_demo_pro_monthly",
      isPublic: true,
    },
    {
      key: "campus",
      name: "Campus Enterprise",
      priceInrPaise: 1999900, // ₹19,999/mo
      interval: "month",
      seatLimit: 1500,
      aiMinutesLimit: 15000,
      features: ["Up to 1,500 active users", "250 hours transcription/mo", "Unlimited classes & branches", "LMS sync & custom exports", "Dedicated onboarding & SLA"],
      razorpayPlanId: "plan_demo_campus_monthly",
      isPublic: true,
    },
  ]).onConflictDoNothing({ target: s.plans.key });

  // 2. Roles + default permissions
  let roleRows = await db
    .insert(s.roles)
    .values((Object.keys(ROLE_META) as RoleKey[]).map((key) => ({
      key,
      name: ROLE_META[key].name,
      description: ROLE_META[key].description,
      isSystem: true,
    })))
    .onConflictDoNothing({ target: s.roles.key })
    .returning();
  if (!roleRows.length) {
    roleRows = await db.select().from(s.roles);
  }
  const roleId = Object.fromEntries(roleRows.map((r) => [r.key, r.id])) as Record<RoleKey, string>;

  await db.insert(s.rolePermissions).values(
    (Object.keys(DEFAULT_ROLE_PERMISSIONS) as RoleKey[]).flatMap((k) =>
      DEFAULT_ROLE_PERMISSIONS[k].map((permission) => ({ roleId: roleId[k], permission })),
    ),
  );

  // 3. Demo Institution on a 14-day trial
  const trialEndsAt = new Date(Date.now() + 14 * 24 * 3600_000);
  const [inst] = await db
    .insert(s.institutions)
    .values({
      name: "Northbridge Institute of Technology",
      slug: "northbridge",
      timezone: "Asia/Kolkata",
      plan: "pro",
      status: "trial",
      trialEndsAt,
      seatLimit: 150,
      aiMinutesLimit: 1800,
      requireHodApproval: true,
    })
    .returning();

  // Two branches (departments) + Math
  const [cse, ece, math] = await db
    .insert(s.departments)
    .values([
      { institutionId: inst.id, name: "Computer Science & Engineering", code: "CSE" },
      { institutionId: inst.id, name: "Electronics & Communication", code: "ECE" },
      { institutionId: inst.id, name: "Mathematics", code: "MATH" },
    ])
    .returning();

  const [btechCse, btechEce] = await db
    .insert(s.programmes)
    .values([
      { departmentId: cse.id, name: "B.Tech Computer Science", code: "BTCS", level: "undergraduate", durationYears: 4 },
      { departmentId: ece.id, name: "B.Tech Electronics", code: "BTEC", level: "undergraduate", durationYears: 4 },
      { departmentId: cse.id, name: "M.Tech Artificial Intelligence", code: "MTAI", level: "postgraduate", durationYears: 2 },
    ])
    .returning();

  const [year] = await db
    .insert(s.academicYears)
    .values({ institutionId: inst.id, label: "2026–27", startsOn: "2026-07-01", endsOn: "2027-06-30", isCurrent: true })
    .returning();

  const [odd, _even] = await db
    .insert(s.semesters)
    .values([
      { academicYearId: year.id, name: "Odd semester 2026", number: 1, startsOn: "2026-07-15", endsOn: "2026-12-10" },
      { academicYearId: year.id, name: "Even semester 2027", number: 2, startsOn: "2027-01-05", endsOn: "2027-05-25" },
    ])
    .returning();

  // Helper to create users
  async function person(name: string, role: RoleKey, extra: Partial<typeof s.userProfiles.$inferInsert> = {}, addr = email(name)) {
    const [u] = await db.insert(s.users).values({ institutionId: inst.id, email: addr, passwordHash }).returning();
    await db.insert(s.userProfiles).values({ userId: u.id, displayName: name, ...extra });
    await db.insert(s.userRoles).values({ userId: u.id, roleId: roleId[role] });
    return u;
  }

  // 4. Platform Owner (owner@lecturelens.dev)
  const owner = await person("Platform Owner", "admin", { title: "LectureLens Founder & SuperAdmin" }, "owner@lecturelens.dev");
  // Grant platform.admin directly
  await db.insert(s.rolePermissions).values({ roleId: roleId.admin, permission: "platform.admin" });

  // 5. Institution Admin & HoD & Faculty
  const admin = await person("Meenakshi Rao", "admin", { title: "Academic Systems Administrator" }, "admin@lecturelens.dev");
  const hodCse = await person("Dr. Suresh Kumar", "hod", { title: "Professor & Head of Department", departmentId: cse.id }, "hod@lecturelens.dev");
  const priya = await person("Priya Sharma", "faculty", { title: "Associate Professor", departmentId: cse.id });
  const rahul = await person("Rahul Verma", "faculty", { title: "Assistant Professor", departmentId: ece.id });
  const anjali = await person("Anjali Krishnan", "faculty", { title: "Professor of Mathematics", departmentId: math.id });
  const neha = await person("Neha Bose", "ta", { title: "Teaching Assistant", departmentId: cse.id });

  // 6. Two Classes (Divisions): Branch CSE Sem 3 A & Branch ECE Sem 3 A
  const [classCse] = await db
    .insert(s.classGroups)
    .values({
      institutionId: inst.id,
      departmentId: cse.id,
      programmeId: btechCse.id,
      academicYearId: year.id,
      semesterNumber: 3,
      section: "A",
      name: "CSE · Sem 3 · A",
      advisorId: priya.id,
    })
    .returning();

  const [classEce] = await db
    .insert(s.classGroups)
    .values({
      institutionId: inst.id,
      departmentId: ece.id,
      programmeId: btechEce.id,
      academicYearId: year.id,
      semesterNumber: 3,
      section: "A",
      name: "ECE · Sem 3 · A",
      advisorId: rahul.id,
    })
    .returning();

  // 7. Students (10 in CSE class, 10 in ECE class)
  const students = [];
  for (const [i, name] of STUDENTS.entries()) {
    const isCse = i < 10;
    const progId = isCse ? btechCse.id : btechEce.id;
    const classId = isCse ? classCse.id : classEce.id;
    const prefix = isCse ? "NB26CS" : "NB26EC";
    const u = await person(name, "student", {
      programmeId: progId,
      classGroupId: classId,
      rollNumber: `${prefix}${String((i % 10) + 1).padStart(3, "0")}`,
    });
    students.push(u);
    // Add student to class group members
    await db.insert(s.classGroupMembers).values({
      groupId: classId,
      userId: u.id,
    });
  }

  // 8. Courses & Offerings
  async function course(code: string, title: string, deptId: string, progId: string, description: string, credits: number, units: string[], outcomes: string[]) {
    const [c] = await db
      .insert(s.courses)
      .values({ institutionId: inst.id, departmentId: deptId, programmeId: progId, code, title, description, credits, createdById: admin.id })
      .returning();
    const unitRows = await db.insert(s.courseUnits).values(units.map((t, i) => ({ courseId: c.id, title: t, position: i }))).returning();
    await db.insert(s.learningOutcomes).values(outcomes.map((d, i) => ({ courseId: c.id, code: `CO${i + 1}`, description: d, position: i })));
    const [off] = await db.insert(s.courseOfferings).values({ courseId: c.id, semesterId: odd.id, section: "A" }).returning();
    return { course: c, units: unitRows, offering: off };
  }

  const ds = await course(
    "CS201", "Data Structures", cse.id, btechCse.id,
    "Design and analysis of fundamental data structures: lists, stacks, queues, trees, heaps, hashing and graphs.",
    4,
    ["Arrays & linked lists", "Stacks & queues", "Trees & binary search trees", "Heaps & priority queues", "Hashing", "Graphs"],
    ["Analyse time and space complexity of operations", "Implement and choose appropriate linear structures", "Apply tree and graph algorithms to problems"],
  );

  const os = await course(
    "CS305", "Operating Systems", cse.id, btechCse.id,
    "Processes, threads, CPU scheduling, synchronisation, memory management, file systems and protection.",
    4,
    ["Processes & threads", "CPU scheduling", "Synchronisation", "Memory management", "File systems"],
    ["Explain OS abstractions", "Evaluate scheduling policies", "Reason about concurrency hazards"],
  );

  const la = await course(
    "MA102", "Linear Algebra", math.id, btechCse.id,
    "Vector spaces, linear maps, matrices, determinants, eigenvalues and applications.",
    3,
    ["Systems of linear equations", "Vector spaces", "Linear transformations", "Eigenvalues & eigenvectors"],
    ["Solve linear systems", "Work with bases and dimension", "Compute and interpret eigenvalues"],
  );

  // Link offerings to classes
  await db.insert(s.classGroupOfferings).values([
    { groupId: classCse.id, offeringId: ds.offering.id },
    { groupId: classCse.id, offeringId: os.offering.id },
    { groupId: classEce.id, offeringId: la.offering.id },
  ]);

  await db.insert(s.courseFaculty).values([
    { offeringId: ds.offering.id, userId: priya.id, role: "lead" },
    { offeringId: ds.offering.id, userId: neha.id, role: "ta", canReviewNotes: true, canReviewQuizzes: false },
    { offeringId: os.offering.id, userId: priya.id, role: "faculty" },
    { offeringId: os.offering.id, userId: rahul.id, role: "lead" },
    { offeringId: la.offering.id, userId: anjali.id, role: "lead" },
  ]);

  await db.insert(s.courseEnrollments).values([
    ...students.map((u) => ({ offeringId: ds.offering.id, userId: u.id })),
    ...students.slice(0, 14).map((u) => ({ offeringId: os.offering.id, userId: u.id })),
    ...students.slice(6).map((u) => ({ offeringId: la.offering.id, userId: u.id })),
  ]);

  // 9. Sample Lecture
  const startedAt = new Date(Date.now() - 2 * 24 * 3600_000);
  const durationMs = 48 * 60_000;
  const [lecture] = await db
    .insert(s.lectureSessions)
    .values({
      offeringId: ds.offering.id,
      unitId: ds.units[2].id,
      facultyId: priya.id,
      title: "Binary Search Trees: search, insert and delete",
      topic: "BST invariant, operations and complexity",
      objectives: ["State the BST ordering invariant", "Trace search and insertion", "Explain the three deletion cases"],
      status: "ended",
      startedAt,
      endedAt: new Date(startedAt.getTime() + durationMs + 4 * 60_000),
      activeMs: durationMs,
      consentConfirmedAt: startedAt,
      consentConfirmedById: priya.id,
    })
    .returning();

  const pageId = randomUUID();
  await db.insert(s.whiteboardPages).values({ id: pageId, sessionId: lecture.id, position: 0, title: "BST example", background: "grid" });
  await db.update(s.lectureSessions).set({ activePageId: pageId }).where(sql`id = ${lecture.id}`);

  const lines: [number, string][] = [
    [15, "Good morning everyone. Today we continue with trees and look at binary search trees."],
    [42, "A binary search tree is a binary tree where every node's left subtree holds smaller keys and the right subtree holds larger keys."],
    [80, "This ordering invariant is what makes searching efficient – at every node we discard one whole subtree."],
    [130, "Let me draw an example on the board. The root is 50, with 30 on the left and 70 on the right."],
    [210, "To search for 40 we compare with 50, go left to 30, then go right and find 40."],
    [300, "Insertion follows the same path as an unsuccessful search, and the new key becomes a leaf."],
    [420, "For exams, remember: search, insert and delete all take time proportional to the height of the tree."],
    [560, "In a balanced tree the height is about log n, but if we insert sorted keys the tree degenerates into a list."],
    [900, "Deletion has three cases. First, deleting a leaf – we simply remove it."],
    [1010, "Second, a node with one child – we splice the child into the parent's place."],
    [1150, "Third, a node with two children – we replace it with its in-order successor, the smallest key in the right subtree."],
    [1500, "A common mistake is to use the in-order predecessor and successor inconsistently. Pick one and stick to it."],
    [2400, "Next class we will see how AVL trees keep the height logarithmic by rotating after inserts."],
  ];

  const segs = await db
    .insert(s.transcriptSegments)
    .values(
      lines.map(([sec, text], i) => ({
        sessionId: lecture.id,
        clientId: `seed-${i}`,
        startMs: sec * 1000,
        endMs: sec * 1000 + Math.max(4000, text.length * 55),
        rawText: text,
        status: "processed" as const,
        source: "manual" as const,
        provider: "sample-data",
      })),
    )
    .returning();

  await db.insert(s.transcriptAnnotations).values([
    { sessionId: lecture.id, segmentId: segs[1].id, kind: "definition", createdById: priya.id },
    { sessionId: lecture.id, segmentId: segs[6].id, kind: "exam", createdById: priya.id },
    { sessionId: lecture.id, segmentId: segs[10].id, kind: "important", createdById: priya.id },
  ]);

  await db.insert(s.lectureBookmarks).values({ sessionId: lecture.id, atMs: 900_000, label: "Deletion cases begin", kind: "important", createdById: priya.id });
  await db.insert(s.lectureTimelineEvents).values([
    { sessionId: lecture.id, type: "session_started", atMs: 0, createdById: priya.id },
    { sessionId: lecture.id, type: "page_created", atMs: 0, pageId, createdById: priya.id },
    { sessionId: lecture.id, type: "session_ended", atMs: durationMs, createdById: priya.id },
  ]);

  // Scheduled draft lecture
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  tomorrow.setHours(10, 0, 0, 0);
  const [draft] = await db
    .insert(s.lectureSessions)
    .values({
      offeringId: ds.offering.id,
      unitId: ds.units[3].id,
      facultyId: priya.id,
      title: "Heaps and priority queues",
      topic: "Binary heaps, heapify and heap sort",
      objectives: ["Describe the heap property", "Implement insert and extract-min"],
      scheduledAt: tomorrow,
    })
    .returning();

  const draftPage = randomUUID();
  await db.insert(s.whiteboardPages).values({ id: draftPage, sessionId: draft.id, position: 0, title: "Page 1" });
  await db.update(s.lectureSessions).set({ activePageId: draftPage }).where(sql`id = ${draft.id}`);

  // Initial usage counters for demo
  const currentMonth = new Date().toISOString().slice(0, 7);
  await db.insert(s.usageCounters).values({
    institutionId: inst.id,
    month: currentMonth,
    audioSeconds: 48 * 60,
    aiRuns: 1,
    ocrPages: 1,
    storageBytes: 15 * 1024 * 1024,
  });

  await db.insert(s.systemSettings).values([
    { institutionId: inst.id, key: "retention.raw_audio_days", value: 180, updatedById: admin.id },
    { institutionId: inst.id, key: "retention.intermediate_days", value: 30, updatedById: admin.id },
    { institutionId: inst.id, key: "capture.require_consent_confirmation", value: true, updatedById: admin.id },
    { institutionId: inst.id, key: "ai.allow_external_training", value: false, updatedById: admin.id },
  ]);

  log(`✓ Seeded ${inst.name} (${inst.status} - ${inst.plan} plan)`);
  log(`  Platform Owner: owner@lecturelens.dev (password: ${SEED_PASSWORD})`);
  log(`  Institution Admin: admin@lecturelens.dev`);
  log(`  HoD: hod@lecturelens.dev`);
  log(`  Faculty: ${email("Priya Sharma")} · ${email("Rahul Verma")}`);
  log(`  Classes: CSE · Sem 3 · A & ECE · Sem 3 · A`);
  return {
    institutionId: inst.id,
    adminId: admin.id,
    ownerId: owner.id,
    hodId: hodCse.id,
    priyaId: priya.id,
    rahulId: rahul.id,
    nehaId: neha.id,
    studentIds: students.map((x) => x.id),
    dsOfferingId: ds.offering.id,
    osOfferingId: os.offering.id,
    laOfferingId: la.offering.id,
    sampleLectureId: lecture.id,
    draftLectureId: draft.id,
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("seed.ts")) {
  seed()
    .then(() => closeDb())
    .catch(async (err) => {
      console.error(err);
      await closeDb();
      process.exit(1);
    });
}
