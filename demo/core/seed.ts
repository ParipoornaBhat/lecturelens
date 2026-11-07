import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db } from "../../packages/db/src";
import * as s from "../../packages/db/src/schema";

export interface CoreSeedResult {
  lectureId: string;
  offeringId: string;
  teacherEmail: string;
  studentEmail: string;
}

/**
 * Seeds or updates the showcase Newton's Laws lecture in the database.
 * Provides pre-seeded state for transcript, board OCR, smart notes, quiz,
 * and review gate so the video scenes run reliably.
 */
export async function seedCoreLecture(): Promise<CoreSeedResult> {
  // 1. Locate teacher and offering
  const [teacher] = await db
    .select()
    .from(s.users)
    .where(eq(s.users.email, "priya.sharma@lecturelens.dev"))
    .limit(1);

  if (!teacher) {
    throw new Error("Base seed not detected. Run 'pnpm db:seed' first.");
  }

  const [offering] = await db
    .select()
    .from(s.courseOfferings)
    .limit(1);

  if (!offering) {
    throw new Error("No course offering found. Run 'pnpm db:seed' first.");
  }

  // 2. Check if the showcase lecture already exists
  const existingLectures = await db
    .select()
    .from(s.lectureSessions)
    .where(eq(s.lectureSessions.title, "Newton's Laws of Motion: F = ma & Applications"))
    .limit(1);

  let lectureId: string;

  if (existingLectures.length > 0) {
    lectureId = existingLectures[0].id;
    // Reset status to "ready" for recording video run
    await db
      .update(s.lectureSessions)
      .set({
        status: "ready",
        sentAt: null,
      })
      .where(eq(s.lectureSessions.id, lectureId));
  } else {
    const startedAt = new Date(Date.now() - 3600_000);
    const endedAt = new Date(startedAt.getTime() + 15 * 60_000);

    const [created] = await db
      .insert(s.lectureSessions)
      .values({
        offeringId: offering.id,
        facultyId: teacher.id,
        title: "Newton's Laws of Motion: F = ma & Applications",
        topic: "Classical Mechanics, Inertia, Second Law, and Free-Body Diagrams",
        objectives: [
          "State and formulate Newton's second law F = ma",
          "Draw free body diagrams with friction, normal and gravitational forces",
          "Calculate net acceleration for multi-force systems",
        ],
        status: "ready",
        startedAt,
        endedAt,
        activeMs: 90_000,
        consentConfirmedAt: startedAt,
        consentConfirmedById: teacher.id,
      })
      .returning();

    lectureId = created.id;
  }

  // 3. Board Pages
  const existingPages = await db
    .select()
    .from(s.whiteboardPages)
    .where(eq(s.whiteboardPages.sessionId, lectureId));

  let page1Id: string;
  let page2Id: string;

  if (existingPages.length >= 2) {
    page1Id = existingPages[0].id;
    page2Id = existingPages[1].id;
  } else {
    page1Id = randomUUID();
    page2Id = randomUUID();

    await db.insert(s.whiteboardPages).values([
      {
        id: page1Id,
        sessionId: lectureId,
        position: 0,
        title: "Free Body Diagram & F = ma",
        background: "plain",
      },
      {
        id: page2Id,
        sessionId: lectureId,
        position: 1,
        title: "Vector Resolution & Worked Example",
        background: "grid",
      },
    ]);

    await db
      .update(s.lectureSessions)
      .set({ activePageId: page1Id })
      .where(eq(s.lectureSessions.id, lectureId));
  }

  // 4. Transcript Segments (timed to match lecture.wav)
  await db
    .delete(s.transcriptSegments)
    .where(eq(s.transcriptSegments.sessionId, lectureId));

  const transcriptLines: [number, number, string][] = [
    [0, 8000, "Good morning class. Today we explore Newton's Second Law of Motion."],
    [8000, 18000, "In classical mechanics, Newton's second law is the mathematical bedrock: force equals mass times acceleration, written as F equals m a."],
    [18000, 28000, "When a net external force acts on an object, it causes the object to accelerate in the direction of the force."],
    [28000, 39000, "The acceleration is directly proportional to the magnitude of the net force and inversely proportional to the object's mass."],
    [39000, 52000, "Let us examine the free body diagram on our board: a block resting on a horizontal surface subjected to an applied force F, opposing friction f, normal force N upwards, and gravity m g downwards."],
    [52000, 65000, "Resolving these vectors allows us to predict the trajectory and dynamics with high precision."],
    [65000, 78000, "Remember this key insight for your upcoming exam: if the net force is zero, the acceleration must be zero, confirming Newton's first law of inertia."],
    [78000, 88000, "Let us now move to real world engineering applications."],
  ];

  const segs = await db
    .insert(s.transcriptSegments)
    .values(
      transcriptLines.map(([startMs, endMs, rawText], i) => ({
        sessionId: lectureId,
        clientId: `core-seg-${i}`,
        startMs,
        endMs,
        rawText,
        status: "processed" as const,
        source: "provider" as const,
        provider: "whisper",
      }))
    )
    .returning();

  // Annotations & bookmarks
  await db
    .delete(s.transcriptAnnotations)
    .where(eq(s.transcriptAnnotations.sessionId, lectureId));

  await db.insert(s.transcriptAnnotations).values([
    {
      sessionId: lectureId,
      segmentId: segs[1].id,
      kind: "definition",
      label: "Newton's Second Law",
      createdById: teacher.id,
    },
    {
      sessionId: lectureId,
      segmentId: segs[6].id,
      kind: "exam",
      label: "Exam Tip: Zero Net Force",
      createdById: teacher.id,
    },
  ]);

  await db
    .delete(s.lectureBookmarks)
    .where(eq(s.lectureBookmarks.sessionId, lectureId));

  await db.insert(s.lectureBookmarks).values([
    {
      sessionId: lectureId,
      atMs: 39000,
      label: "Board FBD Drawing",
      kind: "important",
      createdById: teacher.id,
    },
  ]);

  // Timeline events
  await db
    .delete(s.lectureTimelineEvents)
    .where(eq(s.lectureTimelineEvents.sessionId, lectureId));

  await db.insert(s.lectureTimelineEvents).values([
    { sessionId: lectureId, type: "session_started", atMs: 0, createdById: teacher.id },
    { sessionId: lectureId, type: "page_created", atMs: 1000, pageId: page1Id, createdById: teacher.id },
    { sessionId: lectureId, type: "slide_changed", atMs: 15000, payload: { slideIndex: 1, title: "Second Law: F = ma" }, createdById: teacher.id },
    { sessionId: lectureId, type: "slide_changed", atMs: 35000, payload: { slideIndex: 2, title: "Free Body Diagrams" }, createdById: teacher.id },
    { sessionId: lectureId, type: "session_ended", atMs: 88000, createdById: teacher.id },
  ]);

  // 5. Slides Deck
  const existingDecks = await db
    .select()
    .from(s.lectureSlideDecks)
    .where(eq(s.lectureSlideDecks.sessionId, lectureId));

  let deckId: string;
  if (existingDecks.length > 0) {
    deckId = existingDecks[0].id;
  } else {
    const [d] = await db
      .insert(s.lectureSlideDecks)
      .values({
        sessionId: lectureId,
        title: "Newton's Laws of Motion Presentation",
        kind: "pdf",
        slideCount: 5,
        status: "ready",
        uploadedById: teacher.id,
      })
      .returning();
    deckId = d.id;

    await db.insert(s.lectureSlides).values([
      { deckId, index: 0, title: "Newton's Laws of Motion", bodyText: "Classical Mechanics · Physics 101\nDr. Priya Sharma" },
      { deckId, index: 1, title: "First Law: The Law of Inertia", bodyText: "• An object at rest stays at rest\n• If ΣF = 0, acceleration is zero" },
      { deckId, index: 2, title: "Second Law: F = ma", bodyText: "• F_net = m · a\n• Force causes acceleration proportional to mass\n• SI Unit: 1 Newton = 1 kg·m/s²" },
      { deckId, index: 3, title: "Free Body Diagrams", bodyText: "• Isolate body of mass m\n• Map Normal force N, Gravity W = mg, Applied force F, Friction f_k" },
      { deckId, index: 4, title: "Third Law: Action & Reaction", bodyText: "• For every action, there is an equal and opposite reaction\n• F_AB = - F_BA" },
    ]);
  }

  // 6. Whiteboard Extractions (OCR) - 1 item needs review for Scene 7!
  await db
    .delete(s.whiteboardExtractions)
    .where(sql`page_id IN (${page1Id}, ${page2Id})`);

  await db.insert(s.whiteboardExtractions).values([
    {
      pageId: page1Id,
      provider: "ocr:gemini-1.5-flash",
      kind: "math",
      content: "F_{net} = m \\cdot a, \\quad \\sum F_x = F - f_k = 40\\text{ N}, \\quad a = 4.0\\text{ m/s}^2",
      latex: "F_{net} = m \\cdot a",
      confidence: 0.96,
      needsReview: true, // Needs teacher approval!
    },
    {
      pageId: page2Id,
      provider: "ocr:gemini-1.5-flash",
      kind: "math",
      content: "\\vec{F}_{AB} = -\\vec{F}_{BA}",
      latex: "\\vec{F}_{AB} = -\\vec{F}_{BA}",
      confidence: 0.99,
      needsReview: false,
    },
  ]);

  // 7. Lecture Notes with KaTeX formulas and "from board" references
  await db
    .delete(s.lectureNotes)
    .where(eq(s.lectureNotes.sessionId, lectureId));

  const [note] = await db
    .insert(s.lectureNotes)
    .values({
      sessionId: lectureId,
      title: "Newton's Laws of Motion: Comprehensive Lecture Notes",
      style: "detailed",
      status: "draft",
      revision: 1,
    })
    .returning();

  await db.insert(s.noteSections).values([
    {
      noteId: note.id,
      position: 0,
      kind: "recap",
      heading: "Lecture Overview & Core Takeaways",
      level: 2,
      bodyMarkdown:
        "In this lecture, we established the mathematical framework of classical dynamics. We derived the relationship between net force, mass, and resulting acceleration ($F = ma$) and verified vector equilibrium in free body diagrams.",
      needsReview: false,
      sourceRefs: [{ type: "transcript", startMs: 0, endMs: 18000 }],
    },
    {
      noteId: note.id,
      position: 1,
      kind: "structured",
      heading: "Newton's Second Law Formulation ($F = ma$)",
      level: 2,
      bodyMarkdown:
        "### Mathematical Definition\n\nThe fundamental equation of Newtonian dynamics is:\n\n$$F_{net} = m \\cdot a$$\n\nWhere:\n- **$F_{net}$** is the vector sum of all external forces measured in Newtons ($1\\text{ N} = 1\\text{ kg}\\cdot\\text{m/s}^2$)\n- **$m$** is the inertial mass of the body in kilograms ($kg$)\n- **$a$** is the resulting acceleration vector in meters per second squared ($m/s^2$)",
      needsReview: true, // Flagged for teacher review (Scene 8 & Scene 10)!
      sourceRefs: [
        { type: "transcript", startMs: 8000, endMs: 28000 },
        { type: "board", pageId: page1Id },
      ],
    },
    {
      noteId: note.id,
      position: 2,
      kind: "detailed",
      heading: "Free Body Diagrams & Vector Equilibrium",
      level: 2,
      bodyMarkdown:
        "When isolating a body on a flat horizontal plane:\n- Normal force balances gravity: $N = mg$\n- Net horizontal force: $\\sum F_x = F_{applied} - f_k$\n\nFrom the board notes: with $F_{applied} = 50\\text{ N}$, $f_k = 10\\text{ N}$, and $m = 10\\text{ kg}$, the net acceleration is exactly $4.0\\text{ m/s}^2$.",
      needsReview: false,
      sourceRefs: [
        { type: "board", pageId: page1Id },
        { type: "slide", slideId: deckId, index: 3 },
      ],
    },
    {
      noteId: note.id,
      position: 3,
      kind: "revision_questions",
      heading: "Key Formulas & Self-Check Questions",
      level: 2,
      bodyMarkdown:
        "1. What is the acceleration of a 5 kg object experiencing a net horizontal force of 15 N?\n2. Why must action and reaction forces never cancel each other out on the same object?",
      needsReview: false,
      sourceRefs: [{ type: "transcript", startMs: 65000, endMs: 88000 }],
    },
  ]);

  // 8. Quiz Set with MCQs, explanation, and 1 flagged question for Scene 9
  await db
    .delete(s.quizSets)
    .where(eq(s.quizSets.sessionId, lectureId));

  const [quiz] = await db
    .insert(s.quizSets)
    .values({
      sessionId: lectureId,
      offeringId: offering.id,
      title: "Newton's Second Law & Dynamics Mastery Check",
      instructions: "Answer all questions. Each correct answer carries 1 mark. Explanations are provided upon submission.",
      status: "draft",
      attemptsAllowed: 1, // Will be updated to 3 in Scene 9!
      totalMarks: 3,
      revealPolicy: "after_submit",
    })
    .returning();

  const [q1] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 0,
      type: "mcq_single",
      prompt: "If a 5 kg mass accelerates across a frictionless surface at 3 m/s², what is the magnitude of the net force acting upon it?",
      explanation: "Using Newton's Second Law: F = m · a = 5 kg × 3 m/s² = 15 N.",
      difficulty: "easy",
      topic: "Second Law Calculations",
      marks: 1,
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q1.id, position: 0, text: "15 N", isCorrect: true },
    { questionId: q1.id, position: 1, text: "10 N", isCorrect: false },
    { questionId: q1.id, position: 2, text: "8 N", isCorrect: false },
    { questionId: q1.id, position: 3, text: "1.67 N", isCorrect: false },
  ]);

  const [q2] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 1,
      type: "mcq_single",
      prompt: "A horizontal pulling force of 50 N acts on a 10 kg block against a kinetic friction force of 10 N. What is the resulting acceleration?",
      explanation: "Net force F_net = 50 N - 10 N = 40 N. Acceleration a = F_net / m = 40 / 10 = 4.0 m/s².",
      difficulty: "medium",
      topic: "FBD & Friction",
      marks: 1,
      needsReview: true, // Flagged for teacher review (Scene 9)!
      qualityFlags: ["ambiguous_distractor"],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q2.id, position: 0, text: "4.0 m/s²", isCorrect: true },
    { questionId: q2.id, position: 1, text: "5.0 m/s²", isCorrect: false },
    { questionId: q2.id, position: 2, text: "6.0 m/s²", isCorrect: false },
    { questionId: q2.id, position: 3, text: "1.0 m/s²", isCorrect: false },
  ]);

  const [q3] = await db
    .insert(s.quizQuestions)
    .values({
      quizId: quiz.id,
      position: 2,
      type: "mcq_single",
      prompt: "According to Newton's First Law, what happens to a body if the vector sum of all external forces is zero?",
      explanation: "When ΣF = 0, the body maintains its current state of motion: remaining at rest or continuing at constant velocity.",
      difficulty: "easy",
      topic: "Law of Inertia",
      marks: 1,
      needsReview: false,
      qualityFlags: [],
    })
    .returning();

  await db.insert(s.quizOptions).values([
    { questionId: q3.id, position: 0, text: "It remains at rest or moves at constant velocity", isCorrect: true },
    { questionId: q3.id, position: 1, text: "It decelerates until coming to an immediate halt", isCorrect: false },
    { questionId: q3.id, position: 2, text: "It accelerates uniformly", isCorrect: false },
    { questionId: q3.id, position: 3, text: "Its mass increases", isCorrect: false },
  ]);

  // 9. Flashcards & Glossary
  await db
    .delete(s.flashcards)
    .where(eq(s.flashcards.sessionId, lectureId));

  await db.insert(s.flashcards).values([
    {
      sessionId: lectureId,
      position: 0,
      front: "Newton's Second Law Equation",
      back: "F_net = m · a\nNet force equals mass times acceleration (Units: Newtons, N).",
      status: "approved",
    },
    {
      sessionId: lectureId,
      position: 1,
      front: "Inertial Mass",
      back: "A quantitative measure of an object's resistance to acceleration when a force is applied.",
      status: "approved",
    },
    {
      sessionId: lectureId,
      position: 2,
      front: "Free Body Diagram (FBD)",
      back: "A graphical illustration used to visualize the applied forces, movements, and resulting reactions on a body.",
      status: "approved",
    },
  ]);

  await db
    .delete(s.glossaryTerms)
    .where(eq(s.glossaryTerms.sessionId, lectureId));

  await db.insert(s.glossaryTerms).values([
    {
      sessionId: lectureId,
      term: "Newton (N)",
      definition: "The SI unit of force. One Newton accelerates a 1 kilogram mass by 1 meter per second squared (1 kg·m/s²).",
      status: "approved",
    },
    {
      sessionId: lectureId,
      term: "Friction (f_k)",
      definition: "The contact force resisting relative motion between solid surfaces in contact.",
      status: "approved",
    },
  ]);

  // 10. AI Processing Job representation
  await db
    .delete(s.processingJobs)
    .where(eq(s.processingJobs.sessionId, lectureId));

  const [job] = await db
    .insert(s.processingJobs)
    .values({
      sessionId: lectureId,
      kind: "end_of_lecture",
      status: "completed",
      startedAt: new Date(Date.now() - 300_000),
      completedAt: new Date(Date.now() - 60_000),
    })
    .returning();

  await db.insert(s.processingJobSteps).values([
    {
      jobId: job.id,
      key: "verify_capture",
      position: 0,
      status: "completed",
      attempts: 1,
      output: { chunks: 6, failedChunks: 0 },
    },
    {
      jobId: job.id,
      key: "board_extraction",
      position: 1,
      status: "completed",
      attempts: 1,
      output: { pages: 2, pagesNeedingDescription: 0 },
    },
    {
      jobId: job.id,
      key: "generate_notes",
      position: 2,
      status: "completed",
      attempts: 1,
      output: { sections: 4, extractive: false },
    },
    {
      jobId: job.id,
      key: "generate_quiz",
      position: 3,
      status: "completed",
      attempts: 1,
      output: { questions: 3, extractive: false },
    },
    {
      jobId: job.id,
      key: "generate_study_aids",
      position: 4,
      status: "completed",
      attempts: 1,
      output: { flashcards: 3, glossary: 2 },
    },
    {
      jobId: job.id,
      key: "quality_check",
      position: 5,
      status: "completed",
      attempts: 1,
      output: { flaggedQuestions: 1, flaggedSections: 1 },
    },
  ]);

  // Find a student
  const [student] = await db
    .select()
    .from(s.users)
    .where(eq(s.users.email, "aarav.patel@lecturelens.dev"))
    .limit(1);

  return {
    lectureId,
    offeringId: offering.id,
    teacherEmail: teacher.email,
    studentEmail: student?.email ?? "aarav.patel@lecturelens.dev",
  };
}
