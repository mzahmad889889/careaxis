# Lab-first Clinic SaaS — Design

## Intent

Build a secure, multi-tenant MERN application for multi-branch clinics and diagnostic laboratories. The first release must make the patient-to-result workflow materially faster than the reference HMIS while retaining the operational foundation needed for pharmacy and billing.

## Goals

- Organization, branch, role, and user isolation from the first data model.
- Patient registration with duplicate-safe identifiers.
- Lab catalog, order, sample barcode, result-entry, abnormal-flag, and verification workflow.
- Unified patient ledger interface that can later receive consultation and pharmacy charges.
- Operational dashboard focused on actionable queues rather than a universal module menu.
- Audit trails and least-privilege access for all clinical and financial actions.

## Non-goals for the first release

- Full EMR consultations, appointment scheduling, IPD/OT/dialysis, HR/payroll, and full pharmacy purchasing.
- Live analyzer, SMS, WhatsApp, payment-gateway, and accounting integrations. Their interfaces will be designed for later adapters.

## Architecture

- **Client:** React + TypeScript + Vite, React Router, TanStack Query, and a component library with accessible form controls.
- **API:** Node.js + Express + TypeScript, MongoDB + Mongoose, JWT authentication with organization-scoped authorization.
- **Testing:** Vitest for shared/domain code and API behavior; React Testing Library for critical screens.
- **Deployment shape:** API and web client are separately deployable services. Environment variables contain database and JWT configuration; no credentials live in source.

## Core records

- Organization → Branch → User/Role
- Patient → LabOrder → Sample → Result
- Patient → LedgerEntry
- AuditEvent records who did what, when, and within which organization/branch.

## Security constraints

- Every protected query is organization-scoped; a branch restriction is applied for branch staff.
- Passwords are hashed; tokens are short-lived and never logged.
- Role permissions are explicit and enforced server-side, not only hidden in the UI.
- Patient list responses expose only fields needed by the current workflow.

## Product decisions

- Start lab-first because the supplied client checklist makes lab tracking and report delivery the most differentiated operational loop.
- Use a focused dashboard with role-specific work queues (reception, sample collection, technician, pathologist, manager) rather than exposing every module to everyone.
- Add clinic, pharmacy, billing expansion in later phases on the same patient and ledger foundations.
