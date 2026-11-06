import { relations } from "drizzle-orm";
import * as s from "./schema";

export const institutionsRelations = relations(s.institutions, ({ many }) => ({
  departments: many(s.departments),
  academicYears: many(s.academicYears),
  users: many(s.users),
  courses: many(s.courses),
}));

export const departmentsRelations = relations(s.departments, ({ one, many }) => ({
  institution: one(s.institutions, { fields: [s.departments.institutionId], references: [s.institutions.id] }),
  programmes: many(s.programmes),
  courses: many(s.courses),
}));

export const programmesRelations = relations(s.programmes, ({ one, many }) => ({
  department: one(s.departments, { fields: [s.programmes.departmentId], references: [s.departments.id] }),
  courses: many(s.courses),
}));

export const academicYearsRelations = relations(s.academicYears, ({ one, many }) => ({
  institution: one(s.institutions, { fields: [s.academicYears.institutionId], references: [s.institutions.id] }),
  semesters: many(s.semesters),
}));

export const semestersRelations = relations(s.semesters, ({ one, many }) => ({
  academicYear: one(s.academicYears, { fields: [s.semesters.academicYearId], references: [s.academicYears.id] }),
  offerings: many(s.courseOfferings),
}));

export const usersRelations = relations(s.users, ({ one, many }) => ({
  institution: one(s.institutions, { fields: [s.users.institutionId], references: [s.institutions.id] }),
  profile: one(s.userProfiles, { fields: [s.users.id], references: [s.userProfiles.userId] }),
  roles: many(s.userRoles),
  teaching: many(s.courseFaculty),
  enrollments: many(s.courseEnrollments),
}));

export const userProfilesRelations = relations(s.userProfiles, ({ one }) => ({
  user: one(s.users, { fields: [s.userProfiles.userId], references: [s.users.id] }),
}));

export const userRolesRelations = relations(s.userRoles, ({ one }) => ({
  user: one(s.users, { fields: [s.userRoles.userId], references: [s.users.id] }),
  role: one(s.roles, { fields: [s.userRoles.roleId], references: [s.roles.id] }),
}));

export const rolesRelations = relations(s.roles, ({ many }) => ({
  permissions: many(s.rolePermissions),
  users: many(s.userRoles),
}));

export const rolePermissionsRelations = relations(s.rolePermissions, ({ one }) => ({
  role: one(s.roles, { fields: [s.rolePermissions.roleId], references: [s.roles.id] }),
}));

export const coursesRelations = relations(s.courses, ({ one, many }) => ({
  institution: one(s.institutions, { fields: [s.courses.institutionId], references: [s.institutions.id] }),
  department: one(s.departments, { fields: [s.courses.departmentId], references: [s.departments.id] }),
  programme: one(s.programmes, { fields: [s.courses.programmeId], references: [s.programmes.id] }),
  offerings: many(s.courseOfferings),
  units: many(s.courseUnits),
  subjects: many(s.subjects),
  outcomes: many(s.learningOutcomes),
}));

export const subjectsRelations = relations(s.subjects, ({ one }) => ({
  course: one(s.courses, { fields: [s.subjects.courseId], references: [s.courses.id] }),
}));

export const courseUnitsRelations = relations(s.courseUnits, ({ one }) => ({
  course: one(s.courses, { fields: [s.courseUnits.courseId], references: [s.courses.id] }),
}));

export const learningOutcomesRelations = relations(s.learningOutcomes, ({ one }) => ({
  course: one(s.courses, { fields: [s.learningOutcomes.courseId], references: [s.courses.id] }),
}));

export const courseOfferingsRelations = relations(s.courseOfferings, ({ one, many }) => ({
  course: one(s.courses, { fields: [s.courseOfferings.courseId], references: [s.courses.id] }),
  semester: one(s.semesters, { fields: [s.courseOfferings.semesterId], references: [s.semesters.id] }),
  faculty: many(s.courseFaculty),
  enrollments: many(s.courseEnrollments),
  lectures: many(s.lectureSessions),
}));

export const courseFacultyRelations = relations(s.courseFaculty, ({ one }) => ({
  offering: one(s.courseOfferings, { fields: [s.courseFaculty.offeringId], references: [s.courseOfferings.id] }),
  user: one(s.users, { fields: [s.courseFaculty.userId], references: [s.users.id] }),
}));

export const courseEnrollmentsRelations = relations(s.courseEnrollments, ({ one }) => ({
  offering: one(s.courseOfferings, {
    fields: [s.courseEnrollments.offeringId],
    references: [s.courseOfferings.id],
  }),
  user: one(s.users, { fields: [s.courseEnrollments.userId], references: [s.users.id] }),
}));

export const lectureSessionsRelations = relations(s.lectureSessions, ({ one, many }) => ({
  offering: one(s.courseOfferings, {
    fields: [s.lectureSessions.offeringId],
    references: [s.courseOfferings.id],
  }),
  unit: one(s.courseUnits, { fields: [s.lectureSessions.unitId], references: [s.courseUnits.id] }),
  subject: one(s.subjects, { fields: [s.lectureSessions.subjectId], references: [s.subjects.id] }),
  faculty: one(s.users, { fields: [s.lectureSessions.facultyId], references: [s.users.id] }),
  audioChunks: many(s.lectureAudioChunks),
  segments: many(s.transcriptSegments),
  pages: many(s.whiteboardPages),
  decks: many(s.lectureSlideDecks),
  bookmarks: many(s.lectureBookmarks),
  timeline: many(s.lectureTimelineEvents),
}));

export const lectureAudioChunksRelations = relations(s.lectureAudioChunks, ({ one }) => ({
  session: one(s.lectureSessions, {
    fields: [s.lectureAudioChunks.sessionId],
    references: [s.lectureSessions.id],
  }),
  file: one(s.fileAssets, { fields: [s.lectureAudioChunks.fileAssetId], references: [s.fileAssets.id] }),
}));

export const transcriptSegmentsRelations = relations(s.transcriptSegments, ({ one, many }) => ({
  session: one(s.lectureSessions, {
    fields: [s.transcriptSegments.sessionId],
    references: [s.lectureSessions.id],
  }),
  revisions: many(s.transcriptRevisions),
  annotations: many(s.transcriptAnnotations),
}));

export const transcriptRevisionsRelations = relations(s.transcriptRevisions, ({ one }) => ({
  segment: one(s.transcriptSegments, {
    fields: [s.transcriptRevisions.segmentId],
    references: [s.transcriptSegments.id],
  }),
}));

export const transcriptAnnotationsRelations = relations(s.transcriptAnnotations, ({ one }) => ({
  segment: one(s.transcriptSegments, {
    fields: [s.transcriptAnnotations.segmentId],
    references: [s.transcriptSegments.id],
  }),
}));

export const lectureSlideDecksRelations = relations(s.lectureSlideDecks, ({ one, many }) => ({
  session: one(s.lectureSessions, {
    fields: [s.lectureSlideDecks.sessionId],
    references: [s.lectureSessions.id],
  }),
  slides: many(s.lectureSlides),
}));

export const lectureSlidesRelations = relations(s.lectureSlides, ({ one }) => ({
  deck: one(s.lectureSlideDecks, { fields: [s.lectureSlides.deckId], references: [s.lectureSlideDecks.id] }),
}));

export const whiteboardPagesRelations = relations(s.whiteboardPages, ({ one, many }) => ({
  session: one(s.lectureSessions, {
    fields: [s.whiteboardPages.sessionId],
    references: [s.lectureSessions.id],
  }),
  strokes: many(s.whiteboardStrokes),
  objects: many(s.whiteboardObjects),
  snapshots: many(s.whiteboardSnapshots),
  extractions: many(s.whiteboardExtractions),
}));

export const whiteboardStrokesRelations = relations(s.whiteboardStrokes, ({ one }) => ({
  page: one(s.whiteboardPages, { fields: [s.whiteboardStrokes.pageId], references: [s.whiteboardPages.id] }),
}));

export const whiteboardObjectsRelations = relations(s.whiteboardObjects, ({ one }) => ({
  page: one(s.whiteboardPages, { fields: [s.whiteboardObjects.pageId], references: [s.whiteboardPages.id] }),
}));

export const whiteboardSnapshotsRelations = relations(s.whiteboardSnapshots, ({ one }) => ({
  page: one(s.whiteboardPages, { fields: [s.whiteboardSnapshots.pageId], references: [s.whiteboardPages.id] }),
  file: one(s.fileAssets, { fields: [s.whiteboardSnapshots.fileAssetId], references: [s.fileAssets.id] }),
}));

export const whiteboardExtractionsRelations = relations(s.whiteboardExtractions, ({ one }) => ({
  page: one(s.whiteboardPages, {
    fields: [s.whiteboardExtractions.pageId],
    references: [s.whiteboardPages.id],
  }),
}));

export const processingJobsRelations = relations(s.processingJobs, ({ one, many }) => ({
  session: one(s.lectureSessions, { fields: [s.processingJobs.sessionId], references: [s.lectureSessions.id] }),
  steps: many(s.processingJobSteps),
}));

export const processingJobStepsRelations = relations(s.processingJobSteps, ({ one }) => ({
  job: one(s.processingJobs, { fields: [s.processingJobSteps.jobId], references: [s.processingJobs.id] }),
}));

export const lectureNotesRelations = relations(s.lectureNotes, ({ one, many }) => ({
  session: one(s.lectureSessions, { fields: [s.lectureNotes.sessionId], references: [s.lectureSessions.id] }),
  sections: many(s.noteSections),
  revisions: many(s.noteRevisions),
}));

export const noteSectionsRelations = relations(s.noteSections, ({ one }) => ({
  note: one(s.lectureNotes, { fields: [s.noteSections.noteId], references: [s.lectureNotes.id] }),
}));

export const noteRevisionsRelations = relations(s.noteRevisions, ({ one }) => ({
  note: one(s.lectureNotes, { fields: [s.noteRevisions.noteId], references: [s.lectureNotes.id] }),
}));

export const quizSetsRelations = relations(s.quizSets, ({ one, many }) => ({
  session: one(s.lectureSessions, { fields: [s.quizSets.sessionId], references: [s.lectureSessions.id] }),
  questions: many(s.quizQuestions),
  attempts: many(s.quizAttempts),
}));

export const quizQuestionsRelations = relations(s.quizQuestions, ({ one, many }) => ({
  quiz: one(s.quizSets, { fields: [s.quizQuestions.quizId], references: [s.quizSets.id] }),
  options: many(s.quizOptions),
}));

export const quizOptionsRelations = relations(s.quizOptions, ({ one }) => ({
  question: one(s.quizQuestions, { fields: [s.quizOptions.questionId], references: [s.quizQuestions.id] }),
}));

export const quizAttemptsRelations = relations(s.quizAttempts, ({ one, many }) => ({
  quiz: one(s.quizSets, { fields: [s.quizAttempts.quizId], references: [s.quizSets.id] }),
  student: one(s.users, { fields: [s.quizAttempts.studentId], references: [s.users.id] }),
  responses: many(s.quizResponses),
}));

export const quizResponsesRelations = relations(s.quizResponses, ({ one }) => ({
  attempt: one(s.quizAttempts, { fields: [s.quizResponses.attemptId], references: [s.quizAttempts.id] }),
  question: one(s.quizQuestions, { fields: [s.quizResponses.questionId], references: [s.quizQuestions.id] }),
}));

export const invitationsRelations = relations(s.invitations, ({ one }) => ({
  institution: one(s.institutions, { fields: [s.invitations.institutionId], references: [s.institutions.id] }),
  department: one(s.departments, { fields: [s.invitations.departmentId], references: [s.departments.id] }),
  classGroup: one(s.classGroups, { fields: [s.invitations.classGroupId], references: [s.classGroups.id] }),
  invitedBy: one(s.users, { fields: [s.invitations.invitedById], references: [s.users.id] }),
}));

export const oauthAccountsRelations = relations(s.oauthAccounts, ({ one }) => ({
  user: one(s.users, { fields: [s.oauthAccounts.userId], references: [s.users.id] }),
}));

export const subscriptionsRelations = relations(s.subscriptions, ({ one }) => ({
  institution: one(s.institutions, { fields: [s.subscriptions.institutionId], references: [s.institutions.id] }),
}));

export const invoicesRelations = relations(s.invoices, ({ one }) => ({
  institution: one(s.institutions, { fields: [s.invoices.institutionId], references: [s.institutions.id] }),
}));

export const notificationsRelations = relations(s.notifications, ({ one }) => ({
  user: one(s.users, { fields: [s.notifications.userId], references: [s.users.id] }),
}));

export const flashcardReviewsRelations = relations(s.flashcardReviews, ({ one }) => ({
  user: one(s.users, { fields: [s.flashcardReviews.userId], references: [s.users.id] }),
  flashcard: one(s.flashcards, { fields: [s.flashcardReviews.flashcardId], references: [s.flashcards.id] }),
}));
