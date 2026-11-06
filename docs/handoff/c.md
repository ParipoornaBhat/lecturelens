# Agent C Handoff Note

## 1. Summary of Built Features
- **Marketing site** under `apps/web/src/app/(marketing)/**`:
  - `/` Landing page: hero, how it works (Teach -> AI drafts -> Teacher approves -> Students study), feature highlights, for-teachers and for-students deep-dives, enterprise security & privacy, FAQ, and CTA.
  - `/pricing`: Server component querying the `plans` table with fallback, INR pricing, seat & AI limits, feature lists, and billing FAQ.
  - `/contact`: Contact lead form with validation, stores lead in `contact_leads` table, and queues sales notification email via `queueEmail()`.
  - `/terms`: Institutional Terms of Service.
  - `/privacy`: Academic privacy policy emphasizing zero-training on student data, signed media URLs, and tenant isolation.
  - `sitemap.ts` and `robots.ts` at `apps/web/src/app/` for SEO.
  - Dynamic Open Graph card in `(marketing)/opengraph-image.tsx`.
- **Self-serve signup** at `/signup`:
  - Collects college name, admin name, institutional email, and password.
  - `selfServeSignup()` in `packages/core/src/services/signup.ts`: creates institution on 14-day Pro trial (150 seats, 30 hours AI processing), creates admin user and profile, assigns `admin` role, writes audit log, logs in user, and redirects to `/onboarding`.
- **Onboarding wizard** at `/onboarding`:
  - 5-step guided wizard: Branches (Departments) -> Academic Year & Semesters -> People (Invite faculty & import students CSV) -> First Course & Class -> Done / summary.
  - Resumable: queries database state on load to resume from the first incomplete step.
  - Reusable dashboard checklist component exported from `apps/web/src/app/onboarding/onboarding-checklist.tsx`.
- **Invitations**:
  - `packages/core/src/services/invitations.ts`: `createInvitation()`, `getInvitationByToken()`, `acceptInvitation()`, `listInvitations()`, `revokeInvitation()`.
  - Invitation acceptance page at `/invite/[token]` with options to accept by setting a password or continuing with Google.
  - Automatically assigns role, branch, and class group upon acceptance, and enrolls into class course offerings.
- **Google OAuth with Arctic**:
  - `packages/core/src/auth/oauth.ts`: Google client initialization, state & codeVerifier handling, callback processing.
  - Route handlers: `/api/auth/google` and `/api/auth/google/callback`.
  - Strict security policy: only existing users or emails with pending invitations can sign in. Links Google account to `oauth_accounts` and creates server session.
- **Trial banner**:
  - `apps/web/src/components/billing/trial-banner.tsx`: Displays trial countdown, expiry warning (read-only mode), and upgrade CTAs.
  - Exports `isTrialExpired(institution)` and `isReadOnlyInstitution(institution)` for layout gates.

## 2. Notes for Other Agents & Orchestrator
- **Route clean-up**: Removed legacy `apps/web/src/app/page.tsx` so that `apps/web/src/app/(marketing)/page.tsx` cleanly renders at `/` with the marketing navigation and footer without route conflict.
- **Agent B**: Can now directly import `createInvitation()` from `@lecturelens/core/services/invitations` or `@/lib/services/invitations` for the People page and class invitations.
- **Agent D & E**: Can render `<TrialBanner institution={institution} />` from `@/components/billing/trial-banner` in the admin or faculty app shell, and use `<OnboardingChecklist status={...} />` from `@/app/onboarding/onboarding-checklist` on the admin dashboard.
