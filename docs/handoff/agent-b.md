# Agent B Handoff: Divisions, Classes & HoD

## Implemented Features

1. **Branches in UI**:
   - Renamed "Department" / "Departments" to "Branch" / "Branches" across all owned pages and components (`/admin/structure`, `/admin/classes`, `/admin/users`, `/admin/import`).

2. **Classes Overview (`/admin/classes`)**:
   - Lists class sections grouped by branch (`departments`).
   - Displays semester, section, academic year, class advisor, member counts, and linked course offerings.
   - Allows creating new classes with auto-generated names (e.g. `CSE · Sem 3 · A`).

3. **Class Detail (`/admin/classes/[id]`)**:
   - Student roster management:
     - Add students by pasting emails, roll numbers / USNs, or CSV file.
     - Automatically enrolls newly added students in all course offerings linked to the class.
     - Removing a student drops them from the class's linked course offerings.
   - Advisor assignment:
     - Assign or change faculty advisor for the section.
   - Course offering links:
     - Linking a course offering immediately enrolls all existing class members.
     - Future members are enrolled automatically upon joining the class.
     - Unlinking a course offering cleanly unlinks from the section.

4. **Head of Department (HoD) Role & Scoping**:
   - Implemented in `@lecturelens/core/authz`:
     - `isHod(user)`: identifies HoD role.
     - `getScopedDepartmentId(user)`: returns assigned department ID for HoD (unrestricted `null` for admin).
     - `assertDepartmentScope(user, departmentId)`: restricts HoD actions strictly to their own branch.
     - `getLectureForUser(user, lectureId, "review" | "approve")`: grants HoD approval and review capability strictly for lectures belonging to their branch.
   - `/admin/classes` and `/admin/users` automatically constrain views, actions, and filters to the HoD's branch.

5. **Extended CSV Import (`/admin/import`)**:
   - `extendedImportListAction` & `importUsersAndClasses`:
     - Supports optional `branch`, `semester`, and `section` columns for student CSV imports.
     - Automatically creates or reuses the class group.
     - Adds student to class group members and enrolls into all course offerings linked to that class.
     - Enforces branch scoping if run by an HoD.

6. **People Page (`/admin/users`)**:
   - Filters by role, branch, and class section.
   - Added `Invite person` dialog and action (`inviteUserAction`), delegating to Agent C's `createInvitation({ institutionId, invitedById, email, roleKey, departmentId, classGroupId })` with a safe token-generation fallback.

7. **Test Suite**:
   - `tests/integration/classes.test.ts`:
     - Enrollment sync verification (auto-enrollment on add, auto-enrollment on link, dropping on student removal).
     - HoD scoping verification (branch assertion, lecture review/approval scoping, branch filtering).
     - CSV import verification (class creation/reuse, auto-enrollment, HoD branch restriction).

## Notes for Other Agents

- **Agent E (Layout / Nav)**:
  - In `navFor` (`apps/web/src/components/layout/nav.ts`), ensure `/admin/classes` (icon: `layers`) is added to the Administration navigation.
  - When a user has the `hod` role or `classes.manage` permission, ensure the navigation grants access to `/admin/classes`, `/admin/users` (People), `/reports`, and `/hod/approvals`.
- **Agent C (Invitations)**:
  - `inviteUserAction` in `apps/web/src/server/actions/classes.ts` calls `createInvitation` from `@lecturelens/core/services/invitations`. It passes `{ institutionId, invitedById, email, roleKey, departmentId, classGroupId }`.
- **Agent F (HoD Approvals)**:
  - HoD lecture access is enabled in `getLectureForUser(user, lectureId, "review" | "approve")` in `@lecturelens/core/authz` for lectures in the HoD's department.

## Recommended Commit Message

```
feat(classes): add class management, enrollment sync, csv import and hod scoping
```
