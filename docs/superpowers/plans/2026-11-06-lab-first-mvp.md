# Lab-first Clinic SaaS MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a runnable MERN foundation for a multi-tenant lab-first clinic SaaS with authenticated patient and lab-order workflows.

**Architecture:** A React TypeScript web application consumes an Express TypeScript API. MongoDB persistence is organization-scoped at repository boundaries; domain services own validation and workflow transitions so route handlers remain thin.

**Tech Stack:** React, Vite, TypeScript, React Router, TanStack Query, Node.js, Express, MongoDB, Mongoose, JWT, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-06-lab-first-saas-design.md`

## Global Constraints

- MERN with TypeScript across client and API.
- All protected records must be organization-scoped server-side.
- No patient, credential, or production-data fixture may be committed.
- New business behavior follows red-green-refactor TDD.
- Implementation ruling: package-manager symlinks are unavailable in the Windows sandbox, so the initial API and later web app share one root package while retaining `apps/` source boundaries.

## Review Focus

- Cross-organization identifiers must never reveal or modify another tenant's records.
- Branch staff must not create or view records outside their assigned branch.
- Duplicate patient registration must preserve the existing record and explain the conflict.
- Results cannot be verified before sample collection and technician entry.
- Abnormal flags must remain visible after a result is verified.

---

### Task 1: Repository and service foundation

**Files:**
- Create: `package.json`, `apps/api/*`, `apps/web/*`, `packages/shared/*`
- Test: `apps/api/src/health.test.ts`

**Produces:** A workspace with `npm run test`, `npm run dev`, and a tested API health endpoint.

- [ ] Write a failing health-endpoint test that expects `{ status: 'ok' }`.
- [ ] Run the API test and verify the expected missing-endpoint failure.
- [ ] Implement the minimal Express health route and application factory.
- [ ] Run the API test and workspace suite; verify both pass.

### Task 2: Tenant-aware identity and authorization

**Files:**
- Create: `apps/api/src/modules/auth/*`, `apps/api/src/modules/organizations/*`
- Test: `apps/api/src/modules/auth/auth.test.ts`

**Consumes:** Application factory from Task 1.
**Produces:** `requireAuth`, `requirePermission`, and typed request context with organization and branch identity.

- [ ] Write failing tests for authenticated access, missing token rejection, and organization-scoped request context.
- [ ] Run the focused test and verify it fails because authorization is absent.
- [ ] Implement JWT verification and permission middleware with an injectable token service.
- [ ] Run focused and full tests; verify passing results.

### Task 3: Patient registration and duplicate protection

**Files:**
- Create: `apps/api/src/modules/patients/*`
- Test: `apps/api/src/modules/patients/patient.service.test.ts`

**Consumes:** Auth context from Task 2.
**Produces:** `registerPatient(input, context)` and organization-scoped patient search.

- [ ] Write failing service tests for registration, duplicate mobile/CNIC detection within an organization, and same identifier allowed across different organizations.
- [ ] Run tests and verify expected failures.
- [ ] Implement patient schema, repository, and service validation.
- [ ] Run focused and full tests; verify passing results.

### Task 4: Lab catalog, orders, and sample chain of custody

**Files:**
- Create: `apps/api/src/modules/lab/*`
- Test: `apps/api/src/modules/lab/order.service.test.ts`

**Consumes:** Patient service and auth context.
**Produces:** `createLabOrder`, `collectSample`, and a deterministic sample barcode.

- [ ] Write failing tests for organization-scoped catalog lookup, order creation, and sample collection barcode creation.
- [ ] Run tests and verify expected failures.
- [ ] Implement catalog, order, and sample models plus workflow service.
- [ ] Run focused and full tests; verify passing results.

### Task 5: Result entry, flagging, and verification

**Files:**
- Create: `apps/api/src/modules/results/*`
- Test: `apps/api/src/modules/results/result.service.test.ts`

**Consumes:** Lab workflow from Task 4.
**Produces:** `enterResult` and `verifyResult` with immutable audit events.

- [ ] Write failing tests for reference-range abnormal flags and rejection of verification before sample collection/result entry.
- [ ] Run tests and verify expected failures.
- [ ] Implement result validation, status transitions, and audit-event recording.
- [ ] Run focused and full tests; verify passing results.

### Task 6: Role-specific React work queues

**Files:**
- Create: `apps/web/src/features/auth/*`, `apps/web/src/features/dashboard/*`, `apps/web/src/features/patients/*`, `apps/web/src/features/lab/*`
- Test: `apps/web/src/features/dashboard/dashboard.test.tsx`

**Consumes:** API contracts from Tasks 2–5.
**Produces:** Login, patient registration, lab order, and reception/technician/pathologist queue views.

- [ ] Write failing UI tests for role-specific queue cards and an abnormal-result indicator.
- [ ] Run tests and verify expected failures.
- [ ] Implement typed API client, protected routes, and focused workflow screens.
- [ ] Run focused and full tests; verify passing results.

### Task 7: Unified ledger extension point and documentation

**Files:**
- Create: `apps/api/src/modules/ledger/*`, `README.md`, `.env.example`
- Test: `apps/api/src/modules/ledger/ledger.service.test.ts`

**Consumes:** Patient and lab-order records.
**Produces:** Organization-scoped lab charge ledger entries and local setup documentation.

- [ ] Write failing tests that a lab order creates one ledger entry and cannot be queried cross-tenant.
- [ ] Run tests and verify expected failures.
- [ ] Implement the ledger service and document the local MongoDB setup and environment variables.
- [ ] Run tests, lint, and production builds; verify passing results.
