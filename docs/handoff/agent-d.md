# Agent D Handoff Note: Billing, Usage Limits & Platform Console

## Completed Deliverables
1. **Usage & Plan Limits (`packages/core/src/services/limits.ts`)**:
   - `assertWithinLimits(institutionId, kind, quantityToAdd)`: Enforces seat capacity, monthly AI audio minutes, and storage quotas against active plans and trial deadlines. Throws user-friendly `AppError("FORBIDDEN")` containing `upgradeUrl: "/admin/billing"`.
   - `getInstitutionLimitsAndUsage(institutionId)`: Real-time calculation of active seats, AI audio transcription minutes used, and storage usage, with progress percentages and trial countdowns.
2. **Razorpay Billing & Invoicing (`packages/core/src/services/billing.ts`)**:
   - Subscriptions and Checkout creation for Department Pro and Campus Enterprise plans.
   - `calculateGst` & `extractGstFromTotal`: Standard Indian 18% Goods & Services Tax (GST) calculation (SAC 998434), separated into CGST (9%) + SGST (9%) on tax receipts.
   - Webhook HMAC SHA256 signature verification (`verifyRazorpayWebhookSignature`).
   - Idempotent webhook handling for `subscription.charged`, `subscription.activated`, `subscription.cancelled`, `subscription.halted`, and `payment.failed`.
   - PDF Tax Invoice generation via `jsPDF` (`generateInvoicePdf`).
   - Cancellation at period end and subscription resumption.
3. **Razorpay Webhook Endpoint (`apps/web/src/app/api/webhooks/razorpay/route.ts`)**:
   - Validates `x-razorpay-signature` against raw payload.
   - Updates `subscriptions`, `institutions.status`/`plan`, and inserts `invoices`.
4. **Admin Billing Portal (`apps/web/src/app/(app)/admin/billing/**`)**:
   - Current plan card with status, trial countdown, renewal date, and cancel/resume controls.
   - Live usage meters for Seats, Monthly AI Audio Minutes, and Storage.
   - Plan comparison cards (Free Trial, Department Pro, Campus Enterprise) with Razorpay Checkout modal and dev-mode payment simulation.
   - GSTIN & Legal Billing Address self-serve management form.
   - Invoices table with direct PDF download route (`/admin/billing/invoice/[id]`).
5. **Platform Console (`apps/web/src/app/platform/**`)**:
   - Guarded by `platform.admin` permission.
   - Tenant overview table with status, plan, seats, monthly AI minutes, and calculated MRR (₹).
   - Tenant detail view (`/platform/tenants/[id]`):
     - Extend trial (+7, +14, +30, +60 days).
     - Change plan (Free, Pro, Campus).
     - Suspend or resume tenant.
     - "View as" impersonation button for tenant admins.
   - Contact inquiries / Demo leads list from `contact_leads`.
6. **Tests (`tests/unit/billing-limits.test.ts`)**:
   - 10 passing unit tests verifying limit enforcement, GST calculations, webhook signature checks, webhook idempotency, and PDF generation.

---

## Limit Assertion Integration Points (for Orchestrator / Other Agents during Phase Z)
To enforce plan limits at the respective operational call sites, add this one-line call:

1. **User Creation & Invitations** (`packages/core/src/services/signup.ts` / `invitations.ts` / Agent C / Agent B):
   ```ts
   import { assertWithinLimits } from "@lecturelens/core/services/limits";
   await assertWithinLimits(institutionId, "seats", 1);
   ```

2. **Recording Import & Materials Upload** (`packages/core/src/services/materials.ts` / Agent A / Agent E):
   ```ts
   import { assertWithinLimits } from "@lecturelens/core/services/limits";
   await assertWithinLimits(institutionId, "storage", fileBuffer.byteLength);
   ```

3. **Audio Chunk Receive & Transcription Start** (`packages/core/src/services/transcript.ts` / `processing.ts` / Agent A):
   ```ts
   import { assertWithinLimits } from "@lecturelens/core/services/limits";
   await assertWithinLimits(institutionId, "ai_minutes", Math.ceil(durationSeconds / 60));
   ```
