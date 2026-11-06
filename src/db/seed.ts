/**
 * Development seed. Wipes and recreates realistic sample data.
 *   npm run db:seed
 * Refuses to run when NODE_ENV=production.
 */
import { config } from "dotenv";

config({ path: process.env.NODE_ENV === "test" ? ".env.test" : ".env.local", quiet: true });

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { closeDb, db } from "@/db";
import * as s from "@/db/schema";
import { hashPassword } from "@/lib/auth/password";
import { DEFAULT_ROLE_PERMISSIONS, ROLE_META, type RoleKey } from "@/lib/permissions";

export const SEED_PASSWORD = "Lecture123!";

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

  // Roles + default permissions
  const roleRows = await db
    .insert(s.roles)
    .values((Object.keys(ROLE_META) as RoleKey[]).map((key) => ({ key, name: ROLE_META[key].name, description: ROLE_META[key].description, isSystem: true })))
    .returning();
  const roleId = Object.fromEntries(roleRows.map((r) => [r.key, r.id])) as Record<RoleKey, string>;
  await db.insert(s.rolePermissions).values(
    (Object.keys(DEFAULT_ROLE_PERMISSIONS) as RoleKey[]).flatMap((k) =>
      DEFAULT_ROLE_PERMISSIONS[k].map((permission) => ({ roleId: roleId[k], permission })),
    ),
  );

  // Institution structure
  const [inst] = await db
    .insert(s.institutions)
    .values({ name: "Northbridge Institute of Technology", slug: "northbridge", timezone: "Asia/Kolkata" })
    .returning();
  const [cse, ece, math] = await db
    .insert(s.departments)
    .values([
      { institutionId: inst.id, name: "Computer Science & Engineering", code: "CSE" },
      { institutionId: inst.id, name: "Electronics & Communication", code: "ECE" },
      { institutionId: inst.id, name: "Mathematics", code: "MATH" },
    ])
    .returning();
  const [btechCse] = await db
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
  const [odd] = await db
    .insert(s.semesters)
    .values([
      { academicYearId: year.id, name: "Odd semester 2026", number: 1, startsOn: "2026-07-15", endsOn: "2026-12-10" },
      { academicYearId: year.id, name: "Even semester 2027", number: 2, startsOn: "2027-01-05", endsOn: "2027-05-25" },
    ])
    .returning();

  // People
  async function person(name: string, role: RoleKey, extra: Partial<typeof s.userProfiles.$inferInsert> = {}, addr = email(name)) {
    const [u] = await db.insert(s.users).values({ institutionId: inst.id, email: addr, passwordHash }).returning();
    await db.insert(s.userProfiles).values({ userId: u.id, displayName: name, ...extra });
    await db.insert(s.userRoles).values({ userId: u.id, roleId: roleId[role] });
    return u;
  }
  const admin = await person("Meenakshi Rao", "admin", { title: "Academic Systems Administrator" }, "admin@lecturelens.dev");
  const priya = await person("Priya Sharma", "faculty", { title: "Associate Professor", departmentId: cse.id });
  const rahul = await person("Rahul Verma", "faculty", { title: "Assistant Professor", departmentId: cse.id });
  const anjali = await person("Anjali Krishnan", "faculty", { title: "Professor of Mathematics", departmentId: math.id });
  const neha = await person("Neha Bose", "ta", { title: "Teaching Assistant", departmentId: cse.id });
  const students = [];
  for (const [i, name] of STUDENTS.entries()) {
    students.push(await person(name, "student", { programmeId: btechCse.id, rollNumber: `NB26CS${String(i + 1).padStart(3, "0")}` }));
  }

  // Courses, units, outcomes, offerings
  async function course(code: string, title: string, deptId: string, description: string, credits: number, units: string[], outcomes: string[]) {
    const [c] = await db
      .insert(s.courses)
      .values({ institutionId: inst.id, departmentId: deptId, programmeId: btechCse.id, code, title, description, credits, createdById: admin.id })
      .returning();
    const unitRows = await db.insert(s.courseUnits).values(units.map((t, i) => ({ courseId: c.id, title: t, position: i }))).returning();
    await db.insert(s.learningOutcomes).values(outcomes.map((d, i) => ({ courseId: c.id, code: `CO${i + 1}`, description: d, position: i })));
    const [off] = await db.insert(s.courseOfferings).values({ courseId: c.id, semesterId: odd.id, section: "A" }).returning();
    return { course: c, units: unitRows, offering: off };
  }
  const ds = await course(
    "CS201", "Data Structures", cse.id,
    "Design and analysis of fundamental data structures: lists, stacks, queues, trees, heaps, hashing and graphs.",
    4,
    ["Arrays & linked lists", "Stacks & queues", "Trees & binary search trees", "Heaps & priority queues", "Hashing", "Graphs"],
    ["Analyse time and space complexity of operations", "Implement and choose appropriate linear structures", "Apply tree and graph algorithms to problems"],
  );
  const os = await course(
    "CS305", "Operating Systems", cse.id,
    "Processes, threads, CPU scheduling, synchronisation, memory management, file systems and protection.",
    4,
    ["Processes & threads", "CPU scheduling", "Synchronisation", "Memory management", "File systems"],
    ["Explain OS abstractions", "Evaluate scheduling policies", "Reason about concurrency hazards"],
  );
  const la = await course(
    "MA102", "Linear Algebra", math.id,
    "Vector spaces, linear maps, matrices, determinants, eigenvalues and applications.",
    3,
    ["Systems of linear equations", "Vector spaces", "Linear transformations", "Eigenvalues & eigenvectors"],
    ["Solve linear systems", "Work with bases and dimension", "Compute and interpret eigenvalues"],
  );

  await db.insert(s.courseFaculty).values([
    { offeringId: ds.offering.id, userId: priya.id, role: "lead" },
    { offeringId: ds.offering.id, userId: neha.id, role: "ta", canReviewNotes: true, canReviewQuizzes: false },
    { offeringId: os.offering.id, userId: rahul.id, role: "lead" },
    { offeringId: os.offering.id, userId: priya.id, role: "faculty" },
    { offeringId: la.offering.id, userId: anjali.id, role: "lead" },
  ]);
  await db.insert(s.courseEnrollments).values([
    ...students.map((u) => ({ offeringId: ds.offering.id, userId: u.id })),
    ...students.slice(0, 14).map((u) => ({ offeringId: os.offering.id, userId: u.id })),
    ...students.slice(6).map((u) => ({ offeringId: la.offering.id, userId: u.id })),
  ]);

  // A completed sample lecture (sample transcript is labelled as seed data via provider = "sample-data").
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
  // A few vector strokes: BST nodes as circles drawn around t ≈ 130s.
  const circle = (cx: number, cy: number, r: number, t0: number): s.StrokePoint[] =>
    Array.from({ length: 33 }, (_, i) => {
      const a = (i / 32) * Math.PI * 2;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.5, t0 + i * 40] as s.StrokePoint;
    });
  const nodes: [number, number, number][] = [[800, 160, 130], [560, 360, 140], [1040, 360, 150], [440, 560, 215], [680, 560, 220]];
  await db.insert(s.whiteboardStrokes).values(
    nodes.map(([x, y, t]) => ({
      id: randomUUID(),
      pageId,
      sessionId: lecture.id,
      tool: "pen" as const,
      color: "#3730a3",
      width: 4,
      points: circle(x, y, 48, t * 1000),
      inputType: "pen",
      startedAtMs: t * 1000,
      endedAtMs: t * 1000 + 1300,
    })),
  );
  await db.insert(s.whiteboardObjects).values(
    [["50", 800, 160, 130], ["30", 560, 360, 141], ["70", 1040, 360, 151], ["20", 440, 560, 216], ["40", 680, 560, 221]].map(([label, x, y, t]) => ({
      id: randomUUID(),
      pageId,
      sessionId: lecture.id,
      type: "text" as const,
      geometry: { x: Number(x) - 22, y: Number(y) - 22, w: 44, h: 44 },
      style: { stroke: "#111827", strokeWidth: 2, fontSize: 32 },
      text: String(label),
      createdAtMs: Number(t) * 1000 + 1500,
      modifiedAtMs: Number(t) * 1000 + 1500,
    })),
  );

  // A scheduled (not yet started) lecture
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

  await db.insert(s.systemSettings).values([
    { institutionId: inst.id, key: "retention.raw_audio_days", value: 180, updatedById: admin.id },
    { institutionId: inst.id, key: "retention.intermediate_days", value: 30, updatedById: admin.id },
    { institutionId: inst.id, key: "capture.require_consent_confirmation", value: true, updatedById: admin.id },
    { institutionId: inst.id, key: "ai.allow_external_training", value: false, updatedById: admin.id },
  ]);

  log(`✓ Seeded ${inst.name}`);
  log(`  admin@lecturelens.dev · ${email("Priya Sharma")} · ${email("Aarav Patel")}  (password: ${SEED_PASSWORD})`);
  return { institutionId: inst.id, adminId: admin.id, priyaId: priya.id, rahulId: rahul.id, nehaId: neha.id, studentIds: students.map((x) => x.id), dsOfferingId: ds.offering.id, osOfferingId: os.offering.id, laOfferingId: la.offering.id, sampleLectureId: lecture.id, draftLectureId: draft.id };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("db/seed.ts")) {
  seed()
    .then(() => closeDb())
    .catch(async (err) => {
      console.error(err);
      await closeDb();
      process.exit(1);
    });
}
