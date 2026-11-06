# Review Gate & HoD Approval Architecture

LectureLens enforces a strict content quality gate: **No AI-generated material reaches students until faculty reviews and signs off on it** (and optionally, the Head of Department).

---

## 1. Quality Gates (Pre-Send Requirements)

Before a lecture can be published and emailed to enrolled students, all four gates must pass:

1. **Board Pages & Handwriting Approval**:
   - Typed board text is automatically imported.
   - Any handwritten equations or blackboard photos processed via OCR vision models must be reviewed and approved by the teacher.
   - Unapproved items block publishing on both server and client.

2. **Note Sections Review**:
   - Four-part study notes (Recap, Quick Revision, Structured Notes, Detailed Walkthrough).
   - Any section flagged for low confidence or requiring manual review (`needsReview: true`) must be reviewed and accepted.

3. **Practice Quiz Quality Checks**:
   - The generator verifies question validity (exactly one correct option for MCQ, non-empty explanations, valid distractor options, source citation in lecture timeline).
   - If quality flags exist (e.g. `ambiguous_distractor`, `negative_phrasing`), faculty must edit or regenerate the questions.

4. **Enrollment Check**:
   - At least 1 active student must be enrolled in the section.

---

## 2. Head of Department (HoD) Approval Workflow

Institutions can toggle department oversight with `institutions.requireHodApproval = true`.

### Lifecycle Diagram

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Processing: Lecture Ended / Audio Uploaded
    Processing --> Ready: AI Drafts Generated
    
    state Ready {
        [*] --> TeacherReview
        TeacherReview --> TeacherReview: Edit Notes / Board OCR / Quiz
    }

    Ready --> AwaitingApproval: Submit for Approval (HoD Gate Active)
    
    state AwaitingApproval {
        [*] --> HoDReview: HoD Notified at /hod/approvals
        HoDReview --> ReturnedWithFeedback: HoD Returns with comment
        HoDReview --> HoDApproved: HoD Approves
    }

    ReturnedWithFeedback --> Ready: Teacher addresses feedback
    HoDApproved --> Published: Teacher (or HoD) Clicks "Send to Class"
    Published --> [*]
```

### Server Enforcement

All checks are strictly enforced in `packages/core/src/services/delivery.ts`:

- `publishAndSend`:
  - Throws `AppError("CONFLICT")` if board OCR extractions are pending approval.
  - Throws `AppError("CONFLICT")` if note sections need review.
  - Throws `AppError("CONFLICT")` if quiz questions have quality flags.
  - Throws `AppError("CONFLICT")` if `requireHodApproval` is active and no HoD approval audit record exists.
  - Throws `AppError("CONFLICT")` if lecture status is `awaiting_approval`.

- `resolveLinkToken`:
  - Returns `null` if the lecture session is not in `published` status or has been unpublished.
  - Prevents students from accessing draft or unapproved lectures via cached or forwarded links.

---

## 3. HoD Approval Queue (`/hod/approvals`)

Heads of Department manage submissions at `/hod/approvals`:
- Scoped to the HoD's department branch (`userProfiles.departmentId`).
- Detailed cards showing course code, section, faculty name, submission timestamp, note sections count, quiz questions count, and board pages.
- "Preview student view" button to inspect generated notes, quiz, and board pages.
- Action modal to **Approve** (with optional note) or **Return with feedback** (mandatory comment).
- Instant notifications generated for the faculty member upon decision.
