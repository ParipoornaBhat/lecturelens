/**
 * Showcase Demo seed for Inspirante Institute of Technology.
 * Wipes and recreates realistic sample data for demo showcases and E2E tests:
 *   pnpm db:seed:demo
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomBytes, randomUUID, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import { config } from "dotenv";
import { sql } from "drizzle-orm";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "../../..");

config({ path: path.join(rootDir, process.env.NODE_ENV === "test" ? ".env.test" : ".env"), quiet: true });

import { closeDb, db } from "./index";
import * as s from "./schema";

export const DEMO_PASSWORD = "Lecture123!";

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

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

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

export const DEMO_STUDENTS = [
  "Aarav Patel", "Ananya Iyer", "Vihaan Reddy", "Diya Nair", "Arjun Mehta",
  "Ishita Rao", "Kabir Singh", "Meera Joshi", "Rohan Gupta", "Saanvi Kulkarni",
  "Aditya Menon", "Tara Bhat", "Nikhil Das", "Zara Khan", "Siddharth Pillai",
  "Riya Chatterjee", "Yash Agarwal", "Kavya Hegde", "Dev Malhotra", "Aisha Siddiqui",
  "Tanvi Deshmukh", "Pranav Nambiar", "Sneha Mukherjee", "Harsh Vardhan", "Pooja Sharma",
  "Varun Kapoor", "Shreya Sen", "Ritwik Ghosh", "Ananya Verma", "Aryan Chauhan",
];

const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@lecturelens.dev`;

export async function seedDemo({ quiet = false } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed a production database.");
  const log = (...a: unknown[]) => !quiet && console.log(...a);

  // 1. Wipe everything
  const tables = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public' and tablename not like '__drizzle%'`,
  );
  if (tables.length) {
    await db.execute(sql.raw(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`));
  }

  const passwordHash = await hashPassword(DEMO_PASSWORD);

  // 2. Pricing Plans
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
  ]);

  // 3. Roles + default permissions
  const roleRows = await db
    .insert(s.roles)
    .values((Object.keys(ROLE_META) as RoleKey[]).map((key) => ({
      key,
      name: ROLE_META[key].name,
      description: ROLE_META[key].description,
      isSystem: true,
    })))
    .returning();
  const roleId = Object.fromEntries(roleRows.map((r) => [r.key, r.id])) as Record<RoleKey, string>;
  // Platform operators get their own role. Never grant platform.admin to the tenant "admin" role.
  const [platformRole] = await db
    .insert(s.roles)
    .values({ key: "platform_owner", name: "Platform owner", description: "Operates the LectureLens platform across all institutions.", isSystem: true })
    .returning();
  await db.insert(s.rolePermissions).values({ roleId: platformRole.id, permission: "platform.admin" });

  await db.insert(s.rolePermissions).values(
    (Object.keys(DEFAULT_ROLE_PERMISSIONS) as RoleKey[]).flatMap((k) =>
      DEFAULT_ROLE_PERMISSIONS[k].map((permission) => ({ roleId: roleId[k], permission })),
    ),
  );

  // 4. Demo Institution: Inspirante Institute of Technology on Pro plan
  const trialEndsAt = new Date(Date.now() + 30 * 24 * 3600_000);
  const [inst] = await db
    .insert(s.institutions)
    .values({
      name: "Inspirante Institute of Technology",
      slug: "inspirante",
      timezone: "Asia/Kolkata",
      plan: "pro",
      status: "active",
      trialEndsAt,
      seatLimit: 150,
      aiMinutesLimit: 1800,
      // Teachers review and publish their own lectures. HoD sign-off is an optional policy, off by default.
      requireHodApproval: false,
    })
    .returning();

  // 5. Branches (Departments): CSE, ECE, MECH
  const [cse, ece, mech] = await db
    .insert(s.departments)
    .values([
      { institutionId: inst.id, name: "Computer Science & Engineering", code: "CSE" },
      { institutionId: inst.id, name: "Electronics & Communication Engineering", code: "ECE" },
      { institutionId: inst.id, name: "Mechanical Engineering", code: "MECH" },
    ])
    .returning();

  const [btechCse, btechEce, btechMech] = await db
    .insert(s.programmes)
    .values([
      { departmentId: cse.id, name: "B.Tech Computer Science & Engineering", code: "BTCS", level: "undergraduate", durationYears: 4 },
      { departmentId: ece.id, name: "B.Tech Electronics & Communication", code: "BTEC", level: "undergraduate", durationYears: 4 },
      { departmentId: mech.id, name: "B.Tech Mechanical Engineering", code: "BTME", level: "undergraduate", durationYears: 4 },
    ])
    .returning();

  const [academicYear] = await db
    .insert(s.academicYears)
    .values({ institutionId: inst.id, label: "2026–27", startsOn: "2026-07-01", endsOn: "2027-06-30", isCurrent: true })
    .returning();

  const [oddSem, evenSem] = await db
    .insert(s.semesters)
    .values([
      { academicYearId: academicYear.id, name: "Odd semester 2026", number: 1, startsOn: "2026-07-15", endsOn: "2026-12-10" },
      { academicYearId: academicYear.id, name: "Even semester 2027", number: 2, startsOn: "2027-01-05", endsOn: "2027-05-25" },
    ])
    .returning();

  // Helper to create users
  async function person(name: string, role: RoleKey, extra: Partial<typeof s.userProfiles.$inferInsert> = {}, addr = emailOf(name)) {
    const [u] = await db.insert(s.users).values({ institutionId: inst.id, email: addr, passwordHash }).returning();
    await db.insert(s.userProfiles).values({ userId: u.id, displayName: name, ...extra });
    await db.insert(s.userRoles).values({ userId: u.id, roleId: roleId[role] });
    return u;
  }

  // 6. Users: Owner, Admin, HoD, 2 Teachers
  const owner = await person("Platform Owner", "admin", { title: "LectureLens SuperAdmin" }, "owner@lecturelens.dev");
  await db.insert(s.userRoles).values({ userId: owner.id, roleId: platformRole.id });

  const admin = await person("Dr. Meenakshi Rao", "admin", { title: "Academic Systems Administrator" }, "admin@lecturelens.dev");
  const hod = await person("Dr. Suresh Kumar", "hod", { title: "Professor & Head of Department", departmentId: mech.id }, "hod@lecturelens.dev");
  // Every branch has its own HoD, since HoDs may only approve lectures from their own branch.
  await person("Dr. Anita Desai", "hod", { title: "Professor & Head of Department", departmentId: cse.id }, "hod.cse@lecturelens.dev");
  const rajesh = await person("Prof. Rajesh Sharma", "faculty", { title: "Professor of Physics & Mechanics", departmentId: mech.id }, "rajesh.sharma@lecturelens.dev");
  const priya = await person("Priya Sharma", "faculty", { title: "Associate Professor", departmentId: cse.id }, "priya.sharma@lecturelens.dev");
  const rahul = await person("Rahul Verma", "faculty", { title: "Assistant Professor", departmentId: ece.id }, "rahul.verma@lecturelens.dev");

  // 7. Classes: MECH Sem 1 A, CSE Sem 3 A, ECE Sem 3 A
  const [classMech] = await db
    .insert(s.classGroups)
    .values({
      institutionId: inst.id,
      departmentId: mech.id,
      programmeId: btechMech.id,
      academicYearId: academicYear.id,
      semesterNumber: 1,
      section: "A",
      name: "MECH · Sem 1 · A",
      advisorId: rajesh.id,
    })
    .returning();

  const [classCse] = await db
    .insert(s.classGroups)
    .values({
      institutionId: inst.id,
      departmentId: cse.id,
      programmeId: btechCse.id,
      academicYearId: academicYear.id,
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
      academicYearId: academicYear.id,
      semesterNumber: 3,
      section: "A",
      name: "ECE · Sem 3 · A",
      advisorId: rahul.id,
    })
    .returning();

  // 8. 30 Students with realistic Indian names
  const students = [];
  for (const [i, name] of DEMO_STUDENTS.entries()) {
    let progId = btechMech.id;
    let classId = classMech.id;
    let prefix = "IIT26ME";

    if (i < 10) {
      progId = btechCse.id;
      classId = classCse.id;
      prefix = "IIT26CS";
    } else if (i < 20) {
      progId = btechEce.id;
      classId = classEce.id;
      prefix = "IIT26EC";
    }

    const u = await person(name, "student", {
      programmeId: progId,
      classGroupId: classId,
      rollNumber: `${prefix}${String((i % 10) + 1).padStart(3, "0")}`,
    });
    students.push(u);

    await db.insert(s.classGroupMembers).values({
      groupId: classId,
      userId: u.id,
    });
  }

  // Pre-seed persistent demo sessions for zero-friction E2E tests and demo showcases
  const DEMO_SESSIONS: Array<{ email: string; user: typeof admin; token: string }> = [
    { email: "owner@lecturelens.dev", user: owner, token: "token-owner-demo-session-secret-key-1" },
    { email: "admin@lecturelens.dev", user: admin, token: "token-admin-demo-session-secret-key-2" },
    { email: "priya.sharma@lecturelens.dev", user: priya, token: "token-priya-demo-session-secret-key-3" },
    { email: "rajesh.sharma@lecturelens.dev", user: rajesh, token: "token-rajesh-demo-session-secret-key-4" },
    { email: "hod@lecturelens.dev", user: hod, token: "token-hod-demo-session-secret-key-5" },
    { email: "aarav.patel@lecturelens.dev", user: students[0], token: "token-aarav-demo-session-secret-key-6" },
  ];
  const sessionExpiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
  for (const item of DEMO_SESSIONS) {
    await db.insert(s.sessions).values({
      id: hashToken(item.token),
      userId: item.user.id,
      expiresAt: sessionExpiresAt,
      ip: "127.0.0.1",
      userAgent: "LectureLens-E2E-Playwright",
    });
  }

  // 9. Courses & Offerings
  // Showcase Course: Engineering Physics (PHY101)
  const [phyCourse] = await db
    .insert(s.courses)
    .values({
      institutionId: inst.id,
      departmentId: mech.id,
      programmeId: btechMech.id,
      code: "PHY101",
      title: "Engineering Physics: Classical Mechanics",
      description: "Principles of classical mechanics, Newton's laws, force dynamics, free-body diagram analysis, and rotational motion.",
      credits: 4,
      createdById: admin.id,
    })
    .returning();

  const phyUnits = await db
    .insert(s.courseUnits)
    .values([
      { courseId: phyCourse.id, title: "Units, Dimensions & Vectors", position: 0 },
      { courseId: phyCourse.id, title: "Kinematics in 1D and 2D", position: 1 },
      { courseId: phyCourse.id, title: "Newton's Laws of Motion & Dynamics", position: 2 },
      { courseId: phyCourse.id, title: "Work, Energy, Power & Momentum", position: 3 },
      { courseId: phyCourse.id, title: "Rotational Dynamics & Equilibrium", position: 4 },
    ])
    .returning();

  await db.insert(s.learningOutcomes).values([
    { courseId: phyCourse.id, code: "CO1", description: "State and apply Newton's laws of motion to particle and multi-body systems", position: 0 },
    { courseId: phyCourse.id, code: "CO2", description: "Construct accurate free-body diagrams to evaluate reaction forces and acceleration", position: 1 },
    { courseId: phyCourse.id, code: "CO3", description: "Analyze frictional resistance and mechanical equilibrium", position: 2 },
  ]);

  const [phyOffering] = await db
    .insert(s.courseOfferings)
    .values({ courseId: phyCourse.id, semesterId: oddSem.id, section: "A" })
    .returning();

  // Also seed Data Structures (CS201) for CSE
  const [csCourse] = await db
    .insert(s.courses)
    .values({
      institutionId: inst.id,
      departmentId: cse.id,
      programmeId: btechCse.id,
      code: "CS201",
      title: "Data Structures",
      description: "Fundamental data structures: lists, stacks, queues, trees, heaps, hashing and graphs.",
      credits: 4,
      createdById: admin.id,
    })
    .returning();

  const csUnits = await db
    .insert(s.courseUnits)
    .values([
      { courseId: csCourse.id, title: "Arrays & Linked Lists", position: 0 },
      { courseId: csCourse.id, title: "Stacks & Queues", position: 1 },
      { courseId: csCourse.id, title: "Binary Search Trees", position: 2 },
    ])
    .returning();

  const [csOffering] = await db
    .insert(s.courseOfferings)
    .values({ courseId: csCourse.id, semesterId: oddSem.id, section: "A" })
    .returning();

  // Link offerings to classes
  await db.insert(s.classGroupOfferings).values([
    { groupId: classMech.id, offeringId: phyOffering.id },
    { groupId: classCse.id, offeringId: phyOffering.id },
    { groupId: classEce.id, offeringId: phyOffering.id },
    { groupId: classCse.id, offeringId: csOffering.id },
  ]);

  // Course faculty
  await db.insert(s.courseFaculty).values([
    { offeringId: phyOffering.id, userId: rajesh.id, role: "lead", canReviewNotes: true, canReviewQuizzes: true },
    { offeringId: phyOffering.id, userId: priya.id, role: "faculty", canReviewNotes: true, canReviewQuizzes: true },
    { offeringId: csOffering.id, userId: priya.id, role: "lead", canReviewNotes: true, canReviewQuizzes: true },
  ]);

  // Enroll all 30 students in Physics, and 10 CSE students in Data Structures
  await db.insert(s.courseEnrollments).values([
    ...students.map((u) => ({ offeringId: phyOffering.id, userId: u.id, status: "active" as const })),
    ...students.slice(0, 10).map((u) => ({ offeringId: csOffering.id, userId: u.id, status: "active" as const })),
  ]);

  // 10. Showcase Lecture: "Newton's Laws of Motion"
  const startedAt = new Date(Date.now() - 2 * 24 * 3600_000);
  const durationMs = 75_000; // 75 seconds
  const endedAt = new Date(startedAt.getTime() + durationMs);

  const [showcaseLecture] = await db
    .insert(s.lectureSessions)
    .values({
      offeringId: phyOffering.id,
      unitId: phyUnits[2].id, // Newton's Laws of Motion & Dynamics
      facultyId: rajesh.id,
      title: "Newton's Laws of Motion",
      topic: "Inertia, F = ma, Free Body Diagrams, and Action-Reaction",
      objectives: [
        "Understand the concept of inertia and reference frames",
        "Derive and apply Newton's Second Law: F = ma",
        "Construct and solve Free Body Diagrams (FBD)",
        "Distinguish action-reaction force pairs from equilibrium forces",
      ],
      status: "published",
      startedAt,
      endedAt,
      activeMs: durationMs,
      consentConfirmedAt: startedAt,
      consentConfirmedById: rajesh.id,
      sentAt: new Date(startedAt.getTime() + durationMs + 3600_000),
      language: "en",
    })
    .returning();

  // File assets for showcase lecture
  const [boardPhotoAsset] = await db
    .insert(s.fileAssets)
    .values({
      institutionId: inst.id,
      lectureSessionId: showcaseLecture.id,
      kind: "board_snapshot",
      storageKey: "demo/assets/blackboard.jpg",
      originalName: "blackboard.jpg",
      contentType: "image/jpeg",
      sizeBytes: 163829,
      uploadedById: rajesh.id,
    })
    .returning();

  const [slideDeckAsset] = await db
    .insert(s.fileAssets)
    .values({
      institutionId: inst.id,
      lectureSessionId: showcaseLecture.id,
      kind: "slide_deck",
      storageKey: "demo/assets/slides.pdf",
      originalName: "slides.pdf",
      contentType: "application/pdf",
      sizeBytes: 292295,
      uploadedById: rajesh.id,
    })
    .returning();

  const [audioAsset] = await db
    .insert(s.fileAssets)
    .values({
      institutionId: inst.id,
      lectureSessionId: showcaseLecture.id,
      kind: "audio_chunk",
      storageKey: "demo/assets/lecture.wav",
      originalName: "lecture.wav",
      contentType: "audio/wav",
      sizeBytes: 1749390,
      uploadedById: rajesh.id,
    })
    .returning();

  // Whiteboard page & strokes
  const boardPageId = randomUUID();
  await db.insert(s.whiteboardPages).values({
    id: boardPageId,
    sessionId: showcaseLecture.id,
    position: 0,
    title: "Newton's Laws & FBD",
    background: "plain",
    backgroundAssetId: boardPhotoAsset.id,
  });
  await db.update(s.lectureSessions).set({ activePageId: boardPageId }).where(sql`id = ${showcaseLecture.id}`);

  // Whiteboard snapshot
  const [snapshot] = await db
    .insert(s.whiteboardSnapshots)
    .values({
      pageId: boardPageId,
      sessionId: showcaseLecture.id,
      atMs: 48_000,
      fileAssetId: boardPhotoAsset.id,
      width: 1920,
      height: 1080,
      elementCount: 15,
      reason: "manual",
    })
    .returning();

  // Whiteboard Extractions (OCR) — Approved
  await db.insert(s.whiteboardExtractions).values([
    {
      pageId: boardPageId,
      snapshotId: snapshot.id,
      provider: "gemini-vision",
      kind: "diagram",
      content: "Free Body Diagram (FBD): Block of mass m resting on horizontal plane with upward Normal force N, downward gravity W = mg, forward applied force F_app, and backward friction f_k.",
      latex: "\\Sigma F_y = N - mg = 0 \\implies N = mg; \\quad \\Sigma F_x = F_{\\text{app}} - f_k = m \\cdot a",
      region: { x: 200, y: 150, w: 450, h: 250 },
      confidence: 0.98,
      needsReview: false,
      correctedContent: "FBD: N = mg, F_net = F_app - f_k = ma",
      reviewedById: rajesh.id,
    },
    {
      pageId: boardPageId,
      snapshotId: snapshot.id,
      provider: "gemini-vision",
      kind: "math",
      content: "Newton's Second Law Formula: F = m · a",
      latex: "F = m \\cdot a",
      region: { x: 50, y: 150, w: 200, h: 100 },
      confidence: 0.99,
      needsReview: false,
      correctedContent: "F = m · a",
      reviewedById: rajesh.id,
    },
  ]);

  // Slide Deck & Slides
  const [slideDeck] = await db
    .insert(s.lectureSlideDecks)
    .values({
      sessionId: showcaseLecture.id,
      fileAssetId: slideDeckAsset.id,
      kind: "pdf",
      title: "Newton's Laws of Motion Presentation",
      slideCount: 5,
      status: "ready",
      uploadedById: rajesh.id,
    })
    .returning();

  const slidesData = [
    { index: 0, title: "Newton's Laws of Motion", body: "Engineering Physics (PHY101). Objectives: Inertia, F=ma, Free Body Diagrams, Action-Reaction." },
    { index: 1, title: "First Law of Motion: Law of Inertia", body: "Every body continues in its state of rest or uniform motion unless compelled by a net external force. Sigma F = 0 => a = 0." },
    { index: 2, title: "Second Law: Force & Acceleration", body: "The rate of change of momentum is proportional to the impressed force: F_net = dp/dt = m * a." },
    { index: 3, title: "Third Law: Action & Reaction", body: "For every action, there is an equal and opposite reaction: F_A->B = -F_B->A. Forces act on different bodies." },
    { index: 4, title: "Summary & Engineering Applications", body: "Structural analysis, automotive crash safety, rocket propulsion, and dynamic mechanics." },
  ];
  await db.insert(s.lectureSlides).values(
    slidesData.map((d) => ({
      deckId: slideDeck.id,
      index: d.index,
      title: d.title,
      bodyText: d.body,
    })),
  );

  // Audio Chunk
  await db.insert(s.lectureAudioChunks).values({
    sessionId: showcaseLecture.id,
    seq: 1,
    startMs: 0,
    endMs: durationMs,
    fileAssetId: audioAsset.id,
    mimeType: "audio/wav",
    sizeBytes: 1749390,
    status: "transcribed",
  });

  // Transcript Segments matching narration
  const narrationLines: [number, number, string][] = [
    [0, 11000, "Good morning class. Today we explore Newton's Laws of Motion, the foundational cornerstone of classical mechanics."],
    [11500, 27000, "Isaac Newton's First Law, known as the Law of Inertia, states that every object continues in its state of rest or uniform motion in a straight line unless compelled to change that state by an external net force."],
    [27500, 45000, "The Second Law establishes the relationship between force, mass, and acceleration. It defines force as the rate of change of momentum, which simplifies to the classic formula: F equals m times a. As force increases, acceleration increases proportionately; as mass increases, acceleration decreases."],
    [45500, 63000, "Look at the blackboard. In this free body diagram, a block of mass m rests on a horizontal plane. The downward gravitational force, m g, is balanced by the upward normal force N. An applied pulling force F is opposed by kinetic friction f along the contact interface."],
    [63500, 72000, "Finally, Newton's Third Law governs interactions: For every action, there is an equal and opposite reaction. Forces always occur in matched pairs acting on different bodies."],
    [72500, 75000, "Keep these principles in mind as you study the smart notes and attempt the review quiz."],
  ];

  const segRows = await db
    .insert(s.transcriptSegments)
    .values(
      narrationLines.map(([startMs, endMs, text], i) => ({
        sessionId: showcaseLecture.id,
        clientId: `demo-seg-${i}`,
        startMs,
        endMs,
        rawText: text,
        correctedText: text,
        status: "processed" as const,
        source: "provider" as const,
        provider: "groq-whisper",
        speakerLabel: "Prof. Rajesh Sharma",
        confidence: 0.99,
      })),
    )
    .returning();

  // Transcript annotations
  await db.insert(s.transcriptAnnotations).values([
    { sessionId: showcaseLecture.id, segmentId: segRows[1].id, kind: "definition", label: "First Law Definition", createdById: rajesh.id },
    { sessionId: showcaseLecture.id, segmentId: segRows[2].id, kind: "important", label: "Fundamental Formula F=ma", createdById: rajesh.id },
    { sessionId: showcaseLecture.id, segmentId: segRows[3].id, kind: "exam", label: "Exam FBD Diagram", createdById: rajesh.id },
  ]);

  // Timeline events
  await db.insert(s.lectureTimelineEvents).values([
    { sessionId: showcaseLecture.id, type: "session_started", atMs: 0, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "page_created", atMs: 0, pageId: boardPageId, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "deck_uploaded", atMs: 0, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "slide_changed", atMs: 0, payload: { slideIndex: 0 }, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "slide_changed", atMs: 11500, payload: { slideIndex: 1 }, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "slide_changed", atMs: 27500, payload: { slideIndex: 2 }, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "page_switched", atMs: 45500, pageId: boardPageId, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "slide_changed", atMs: 63500, payload: { slideIndex: 3 }, createdById: rajesh.id },
    { sessionId: showcaseLecture.id, type: "session_ended", atMs: durationMs, createdById: rajesh.id },
  ]);

  // AI Processing Job: Completed
  const [procJob] = await db
    .insert(s.processingJobs)
    .values({
      sessionId: showcaseLecture.id,
      kind: "end_of_lecture",
      status: "completed",
      startedAt: new Date(endedAt.getTime() + 1000),
      completedAt: new Date(endedAt.getTime() + 15000),
      requestedById: rajesh.id,
    })
    .returning();

  await db.insert(s.processingJobSteps).values([
    { jobId: procJob.id, key: "transcribe", position: 0, status: "completed", completedAt: new Date(endedAt.getTime() + 3000) },
    { jobId: procJob.id, key: "ocr", position: 1, status: "completed", completedAt: new Date(endedAt.getTime() + 6000) },
    { jobId: procJob.id, key: "notes", position: 2, status: "completed", completedAt: new Date(endedAt.getTime() + 10000) },
    { jobId: procJob.id, key: "quiz", position: 3, status: "completed", completedAt: new Date(endedAt.getTime() + 14000) },
  ]);

  // Approved Notes
  const [notes] = await db
    .insert(s.lectureNotes)
    .values({
      sessionId: showcaseLecture.id,
      style: "detailed",
      title: "Newton's Laws of Motion — Comprehensive Study Notes",
      status: "published",
      revision: 1,
      approvedById: rajesh.id,
      approvedAt: new Date(endedAt.getTime() + 20000),
      publishedAt: new Date(endedAt.getTime() + 25000),
    })
    .returning();

  await db.insert(s.noteSections).values([
    {
      noteId: notes.id,
      position: 0,
      kind: "recap",
      heading: "Quick Revision & Executive Summary",
      bodyMarkdown: `Newton's three laws govern classical mechanical systems. **Inertia** maintains velocity when net force is zero. **F = ma** defines the linear acceleration resulting from net unbalanced forces. **Action and Reaction** describes universal symmetric interaction pairs between distinct bodies.`,
      needsReview: false,
    },
    {
      noteId: notes.id,
      position: 1,
      kind: "structured",
      heading: "1. First Law: The Principle of Inertia",
      bodyMarkdown: `An object at rest remains at rest, and an object in motion continues in uniform motion in a straight line, unless acted upon by a net external force.
$$\\sum \\vec{F} = 0 \\implies \\vec{a} = 0 \\implies \\vec{v} = \\text{constant}$$
* **Inertial Reference Frame:** A reference frame where Newton's first law holds valid without fictitious forces.
* **Mass ($m$):** The quantitative scalar measure of an object's inertia.`,
      sourceRefs: [{ type: "transcript", startMs: 11500, endMs: 27000 }],
      needsReview: false,
    },
    {
      noteId: notes.id,
      position: 2,
      kind: "structured",
      heading: "2. Second Law: Force, Mass & Acceleration",
      bodyMarkdown: `The rate of change of momentum is directly proportional to the impressed net force:
$$\\vec{F}_{\\text{net}} = \\frac{d\\vec{p}}{dt} = m \\frac{d\\vec{v}}{dt} = m\\vec{a}$$
In Cartesian coordinate components:
* $\\sum F_x = m a_x$
* $\\sum F_y = m a_y$
* $\\sum F_z = m a_z$`,
      sourceRefs: [
        { type: "board", pageId: boardPageId },
        { type: "slide", slideId: slideDeck.id, index: 2 },
      ],
      needsReview: false,
    },
    {
      noteId: notes.id,
      position: 3,
      kind: "detailed",
      heading: "3. Free Body Diagram (FBD) Analysis",
      bodyMarkdown: `From the teacher's whiteboard diagram:
For a block of mass $m$ pulled horizontally on a flat surface with friction:
1. **Vertical Equilibrium:**
   $$\\sum F_y = N - mg = 0 \\implies N = mg$$
2. **Horizontal Dynamics:**
   $$\\sum F_x = F_{\\text{app}} - f_k = m \\cdot a$$
   Where kinetic friction $f_k = \\mu_k N = \\mu_k mg$.
3. **Resulting Acceleration:**
   $$a = \\frac{F_{\\text{app}} - \\mu_k mg}{m}$$`,
      sourceRefs: [{ type: "board", pageId: boardPageId }],
      needsReview: false,
    },
    {
      noteId: notes.id,
      position: 4,
      kind: "structured",
      heading: "4. Third Law: Action-Reaction Pairs",
      bodyMarkdown: `Whenever object $A$ exerts a force on object $B$, object $B$ exerts an equal and opposite force on object $A$:
$$\\vec{F}_{A \\to B} = -\\vec{F}_{B \\to A}$$
> **Important Distinction:** Action and reaction forces act on **different bodies**; they never cancel each other out on a single free-body diagram!`,
      sourceRefs: [{ type: "transcript", startMs: 63500, endMs: 72000 }],
      needsReview: false,
    },
  ]);

  // Approved Quiz Set
  const [quiz] = await db
    .insert(s.quizSets)
    .values({
      sessionId: showcaseLecture.id,
      offeringId: phyOffering.id,
      title: "Newton's Laws of Motion: Concept & Application Quiz",
      instructions: "Answer all 5 questions. Check your reasoning with the explanations after submitting.",
      status: "published",
      attemptsAllowed: 3,
      totalMarks: 5,
      approvedById: rajesh.id,
      publishedAt: new Date(endedAt.getTime() + 25000),
    })
    .returning();

  // Question 1: MCQ on First Law
  const [q1] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 0,
      type: "mcq_single",
      prompt: "Under what condition does an object maintain a constant velocity in an inertial reference frame?",
      explanation: "Newton's First Law states that velocity remains constant if and only if the vector sum of all external forces is zero (Sigma F = 0).",
      difficulty: "easy",
      marks: 1,
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q1.id, position: 0, text: "The net external force acting on the object is exactly zero", isCorrect: true },
    { questionId: q1.id, position: 1, text: "A continuous positive thrust is applied to overcome natural decay", isCorrect: false },
    { questionId: q1.id, position: 2, text: "The gravitational force completely cancels out atmospheric drag", isCorrect: false },
    { questionId: q1.id, position: 3, text: "The object possesses zero inertial mass", isCorrect: false },
  ]);

  // Question 2: MCQ on F = ma numerical
  const [q2] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 1,
      type: "mcq_single",
      prompt: "A horizontal net force of 20 N is applied to a 4 kg block on a frictionless surface. What is the resulting acceleration?",
      explanation: "Using Newton's Second Law: a = F / m = 20 N / 4 kg = 5 m/s².",
      difficulty: "easy",
      marks: 1,
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q2.id, position: 0, text: "5 m/s²", isCorrect: true },
    { questionId: q2.id, position: 1, text: "80 m/s²", isCorrect: false },
    { questionId: q2.id, position: 2, text: "0.2 m/s²", isCorrect: false },
    { questionId: q2.id, position: 3, text: "16 m/s²", isCorrect: false },
  ]);

  // Question 3: Multi-select on Third Law
  const [q3] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 2,
      type: "mcq_multi",
      prompt: "Which of the following statements about Newton's Third Law are TRUE? (Select all that apply)",
      explanation: "Action-reaction pairs act on different objects, are equal in magnitude, opposite in direction, and occur simultaneously.",
      difficulty: "medium",
      marks: 1,
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q3.id, position: 0, text: "Action and reaction forces act simultaneously on different bodies", isCorrect: true },
    { questionId: q3.id, position: 1, text: "Action and reaction forces are strictly equal in magnitude and opposite in direction", isCorrect: true },
    { questionId: q3.id, position: 2, text: "Action precedes reaction by a measurable relativistic time delay", isCorrect: false },
    { questionId: q3.id, position: 3, text: "Action and reaction cancel each other out on a single object in equilibrium", isCorrect: false },
  ]);

  // Question 4: True / False
  const [q4] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 3,
      type: "true_false",
      prompt: "True or False: The Normal force N and gravitational force mg acting on a resting book form a Newton's Third Law action-reaction pair.",
      explanation: "False! Both N and mg act on the SAME body (the book). An action-reaction pair must act on two different interacting bodies (e.g., book on table vs table on book).",
      difficulty: "medium",
      marks: 1,
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q4.id, position: 0, text: "True", isCorrect: false },
    { questionId: q4.id, position: 1, text: "False", isCorrect: true },
  ]);

  // Question 5: Short Answer
  const [q5] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 4,
      type: "short_answer",
      prompt: "Explain why a standing bus passenger lunges forward when the bus driver suddenly hits the brakes.",
      explanation: "Due to inertia of motion, the passenger's body tends to continue moving forward at the bus's original velocity while the bus decelerates beneath them.",
      difficulty: "medium",
      marks: 1,
      answerSpec: { keywords: ["inertia", "motion", "velocity", "forward"] },
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  // Flashcards (FSRS study)
  await db.insert(s.flashcards).values([
    { sessionId: showcaseLecture.id, position: 0, front: "What is an inertial reference frame?", back: "A coordinate frame in which Newton's First Law holds true without invoking fictitious forces.", status: "published" },
    { sessionId: showcaseLecture.id, position: 1, front: "State Newton's Second Law in equation form.", back: "F_net = dp/dt = m * a", status: "published" },
    { sessionId: showcaseLecture.id, position: 2, front: "Why don't action and reaction forces cancel each other out?", back: "Because they act on two different interacting bodies, never on the same object.", status: "published" },
    { sessionId: showcaseLecture.id, position: 3, front: "What is the formula for kinetic friction on a level surface?", back: "f_k = mu_k * N = mu_k * m * g", status: "published" },
  ]);

  // Glossary Terms
  await db.insert(s.glossaryTerms).values([
    { sessionId: showcaseLecture.id, term: "Inertia", definition: "The resistance of any physical object to any change in its velocity.", status: "published" },
    { sessionId: showcaseLecture.id, term: "Newton (N)", definition: "The SI unit of force required to accelerate 1 kg of mass at 1 m/s².", status: "published" },
    { sessionId: showcaseLecture.id, term: "Free Body Diagram", definition: "A graphical illustration used to visualize the applied forces, movements, and resulting reactions on a body.", status: "published" },
    { sessionId: showcaseLecture.id, term: "Normal Force", definition: "The perpendicular contact force exerted by a surface on an object pressing against it.", status: "published" },
  ]);

  // HoD Approval record in audit logs
  await db.insert(s.auditLogs).values({
    institutionId: inst.id,
    actorId: hod.id,
    action: "lecture.approve",
    entityType: "lecture",
    entityId: showcaseLecture.id,
    metadata: {
      comment: "Comprehensive coverage of Newton's laws with verified whiteboard FBD and high quality quiz questions. Approved for student distribution.",
      reviewer: "Dr. Suresh Kumar",
    },
  });

  // Student Access Links & Views for all 30 students
  const expiresAt = new Date(Date.now() + 60 * 24 * 3600_000);
  for (const student of students) {
    const token = randomBytes(24).toString("base64url");
    await db.insert(s.lectureAccessLinks).values({
      sessionId: showcaseLecture.id,
      studentId: student.id,
      tokenHash: hashToken(token),
      expiresAt,
      firstOpenedAt: new Date(Date.now() - 24 * 3600_000),
      lastOpenedAt: new Date(),
      openCount: 2,
    });

    // 24 out of 30 students have viewed the lecture
    if (Math.random() > 0.2) {
      await db.insert(s.lectureViews).values({
        sessionId: showcaseLecture.id,
        studentId: student.id,
        via: "portal",
      });
    }
  }

  // Quiz Attempts and Responses for 18 students (for rich analytics)
  const attemptingStudents = students.slice(0, 18);
  for (const [idx, student] of attemptingStudents.entries()) {
    // Scores: some get 5/5, some 4/5, some 3/5
    const isPerfect = idx % 3 === 0;
    const isGood = idx % 3 === 1;
    const score = isPerfect ? 5 : isGood ? 4 : 3;

    const [attempt] = await db
      .insert(s.quizAttempts)
      .values({
        quizId: quiz.id,
        studentId: student.id,
        attemptNo: 1,
        status: "graded",
        questionOrder: [q1.id, q2.id, q3.id, q4.id, q5.id],
        startedAt: new Date(Date.now() - 12 * 3600_000 + idx * 600_000),
        submittedAt: new Date(Date.now() - 12 * 3600_000 + idx * 600_000 + 420_000),
        gradedAt: new Date(Date.now() - 12 * 3600_000 + idx * 600_000 + 421_000),
        score,
        maxScore: 5,
      })
      .returning();

    // Responses
    await db.insert(s.quizResponses).values([
      { attemptId: attempt.id, questionId: q1.id, response: 0, isCorrect: true, awardedMarks: 1 },
      { attemptId: attempt.id, questionId: q2.id, response: 0, isCorrect: true, awardedMarks: 1 },
      { attemptId: attempt.id, questionId: q3.id, response: [0, 1], isCorrect: isPerfect || isGood, awardedMarks: isPerfect || isGood ? 1 : 0 },
      { attemptId: attempt.id, questionId: q4.id, response: 1, isCorrect: isPerfect, awardedMarks: isPerfect ? 1 : 0 },
      { attemptId: attempt.id, questionId: q5.id, response: "Due to inertia of motion, body continues moving forward.", isCorrect: true, awardedMarks: 1 },
    ]);
  }

  // 11. Empty Draft Lecture: "Friction & Inclined Planes" (Ready to record live)
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  tomorrow.setHours(10, 0, 0, 0);

  const [draftLecture] = await db
    .insert(s.lectureSessions)
    .values({
      offeringId: phyOffering.id,
      unitId: phyUnits[2].id,
      facultyId: rajesh.id,
      title: "Friction & Inclined Planes: Force Resolution and Coefficients",
      topic: "Static vs Kinetic Friction, Angle of Repose, and Inclined Planes",
      objectives: [
        "Distinguish between static and kinetic friction coefficients",
        "Resolve gravitational vectors on an inclined plane",
        "Calculate the critical angle of repose",
      ],
      status: "draft",
      scheduledAt: tomorrow,
    })
    .returning();

  const draftPageId = randomUUID();
  await db.insert(s.whiteboardPages).values({
    id: draftPageId,
    sessionId: draftLecture.id,
    position: 0,
    title: "Page 1",
    background: "plain",
  });
  await db.update(s.lectureSessions).set({ activePageId: draftPageId }).where(sql`id = ${draftLecture.id}`);

  // 12. Ended CS lecture ready for review and send: "Binary Search Trees"
  const bstStart = new Date(Date.now() - 2 * 24 * 3600_000);
  const bstEnd = new Date(bstStart.getTime() + 20 * 60_000);
  const [bstLecture] = await db
    .insert(s.lectureSessions)
    .values({
      offeringId: csOffering.id,
      unitId: csUnits[2].id,
      facultyId: priya.id,
      title: "Binary Search Trees",
      topic: "BST property, search, insert and delete",
      objectives: ["State the BST ordering property", "Search and insert in O(h) time", "Explain why balance matters"],
      status: "ended",
      startedAt: bstStart,
      endedAt: bstEnd,
      activeMs: 20 * 60_000,
      consentConfirmedAt: bstStart,
      consentConfirmedById: priya.id,
      language: "en",
    })
    .returning();
  const bstPageId = randomUUID();
  await db.insert(s.whiteboardPages).values({ id: bstPageId, sessionId: bstLecture.id, position: 0, title: "Page 1", background: "plain" });
  await db.update(s.lectureSessions).set({ activePageId: bstPageId }).where(sql`id = ${bstLecture.id}`);
  const bstSegments: [number, number, string][] = [
      [0, 15000, "A binary search tree keeps every left descendant smaller than its node and every right descendant larger."],
      [15500, 40000, "To search, compare the key with the current node and go left or right. Each step discards half the remaining tree when it is balanced."],
      [40500, 70000, "Insertion follows the same path and attaches the new key at the empty spot. If the tree becomes skewed, the height grows and operations slow to linear time."],
  ];
  await db.insert(s.transcriptSegments).values(
    bstSegments.map(([startMs, endMs, text], i) => ({
      sessionId: bstLecture.id,
      clientId: `demo-bst-seg-${i}`,
      startMs,
      endMs,
      rawText: text,
      correctedText: text,
      status: "processed" as const,
      source: "provider" as const,
      provider: "groq-whisper",
      speakerLabel: "Dr. Priya Sharma",
      confidence: 0.98,
    })),
  );

  // System settings
  await db.insert(s.systemSettings).values([
    { institutionId: inst.id, key: "retention.raw_audio_days", value: 180, updatedById: admin.id },
    { institutionId: inst.id, key: "retention.intermediate_days", value: 30, updatedById: admin.id },
    { institutionId: inst.id, key: "capture.require_consent_confirmation", value: true, updatedById: admin.id },
    { institutionId: inst.id, key: "ai.allow_external_training", value: false, updatedById: admin.id },
  ]);

  log(`✓ Successfully seeded demo institution: ${inst.name} (${inst.plan} plan)`);
  log(`  Institution Admin: admin@lecturelens.dev (password: ${DEMO_PASSWORD})`);
  log(`  HoD (MECH): hod@lecturelens.dev`);
  log(`  Faculty 1 (Physics/MECH): rajesh.sharma@lecturelens.dev`);
  log(`  Faculty 2 (CSE): priya.sharma@lecturelens.dev`);
  log(`  Classes: MECH · Sem 1 · A, CSE · Sem 3 · A, ECE · Sem 3 · A (30 students enrolled)`);
  log(`  Showcase Lecture: "Newton's Laws of Motion" (ID: ${showcaseLecture.id})`);
  log(`  Draft Lecture: "Friction & Inclined Planes" (ID: ${draftLecture.id})`);

  return {
    institutionId: inst.id,
    adminId: admin.id,
    ownerId: owner.id,
    hodId: hod.id,
    rajeshId: rajesh.id,
    priyaId: priya.id,
    studentIds: students.map((x) => x.id),
    phyOfferingId: phyOffering.id,
    showcaseLectureId: showcaseLecture.id,
    draftLectureId: draftLecture.id,
  };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("seed-demo.ts")) {
  seedDemo()
    .then(() => closeDb())
    .catch(async (err) => {
      console.error(err);
      await closeDb();
      process.exit(1);
    });
}
