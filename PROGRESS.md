# CareAxis development checkpoint — 12 November 2026 (sample rejection)

Primary source project: `C:\Users\HP\Documents\Codex\2026-11-06\hi\outputs\clinic-saas`.
Repository: private GitHub repo `mzahmad889889/careaxis` (default branch `main`).

## Current demo scope

CareAxis is a lab-first demonstration built with React/Vite, Express/TypeScript and MongoDB/Mongoose, with an in-memory demo adapter. The end-to-end slice covers login, patient registration and directory, catalog administration, priced lab orders, per-investigation sample collection with barcode labels, processing, result entry, review with return-for-correction, verification, order history and printable reports. Demo records are fictional and reset when the server restarts.

This is not a production clinical system and not the complete clinic SaaS in the client brief. It supports one configured organization and one administrator per server. Tenant-scoped storage is present, but tenant onboarding, staff accounts and permissions, and branch management are not implemented.

## Verification (this checkpoint)

- `npm test`: 7 files, 37 tests passed (API tests plus a Code 128 encoding test that decodes the generated bar pattern with an independent checker).
- `npm run build`: API TypeScript compilation and Vite production build passed.
- Browser walkthrough in demo mode: order with three investigations (two sharing a sample type) created three separate samples; partial collection kept the order awaiting collection; the generic status endpoint was refused; scanning/typing a sample ID opened the order; collecting the last sample moved the order to Collected. Rendered barcode bars matched the tested encoding.
- Rejection walkthrough in demo mode: a collected sample was rejected from the Samples tab (category and reason required); the record stayed visible with its reason and replacement link, the order returned to awaiting collection, the replacement label printed with a recollection marker while the rejected label was withdrawn, and collecting the replacement moved the order back to Collected. Checked at a true 375 px width with the reject form open (no horizontal scroll).
- Phone width: checked at a true 375 px viewport (same-origin frame) — no horizontal page scroll. A pre-existing overflow from the hidden table header was fixed.
- Print: label layout was checked by applying the print stylesheet on screen at A4 width (58 × 34 mm labels, no clipped content). The browser's native print dialog and output on a physical label printer were not tested.
- Not verified: scanning printed labels with a hardware scanner; MongoDB persistence against a running database.

## Implemented

- Responsive workspace shell, overview, patient registration/search, lab orders.
- Cookie-based administrator login, login throttling, request validation and tenant-scoped storage adapters.
- Catalog administration: add/edit/deactivate/reactivate tests, server-side price validation, change log per test; orders keep a snapshot of test details and price.
- Sample tracking: one sample record per ordered investigation, random immutable IDs (`SMP-` + 10 characters), sample type from the order snapshot, collection time and actor, duplicate collection refused, order reaches Collected only when all samples are collected. Legacy orders (created before sample tracking) keep the manual order-level step.
- Sample ID lookup for scanners/keyboard entry and printable Code 128 labels with demo markings.
- Sample rejection and recollection: required category and reason; the rejected record is kept and linked to a replacement sample with a new ID; the order returns to awaiting collection and advances again only when every investigation has a collected, non-rejected sample. Rejection is blocked after results are submitted or verified. Recollection labels are marked and rejected samples are not printed.
- Guarded order workflow: Ordered → Collected → Processing → Review → Verified.
- Result submission with qualitative values and optional one-sided limits, server-calculated flags from supplied limits only, return-for-correction with reason and prior-value history, review/verification, and verified report printing.

## Known limitations of the sample milestone

- A mistaken collection can only be handled by rejecting the sample and recollecting; there is no plain "undo collection".
- If storage fails after a sample is rejected but before its replacement is created, that investigation has no active sample and the order cannot reach Collected; there is no in-app repair yet.
- Rejection reasons are not yet reported or analysed (for example per collector or per category).
- Labels are laid out for A4 cut-outs, not for a specific label printer or label stock.
- If an order request fails part-way, unused sample records can remain without an order; they cannot be collected. A tracked order whose sample records are missing cannot reach Collected.
- Sample lookup and collection scan all samples of the organization in application code; this needs an indexed query before large data volumes.
- The JsBarcode library adds about 80 KB to the web bundle because it includes all of its barcode formats.

## Remaining / roadmap

- Rejection reporting, label-printer templates, configurable organization/report identity and analyzer integrations.
- Multiple users, role-based permissions (for example separate collection, technician and pathologist roles), organization onboarding, branch controls and production-ready audit operations.
- Clinic OPD/appointments/EMR, pharmacy stock and dispensing, unified billing/ledger/refunds/cash closing, and employee/attendance/payroll features from the supplied brief.
- Deployment hardening, backup/restore, MongoDB integration coverage, accessibility review and a production security review.

## Known differences from the supplied brief

| Brief area | Current state |
| --- | --- |
| Lab catalog, orders, results and reports | Demo workflow implemented; the single administrator manages the catalog. |
| Sample barcoding and tracking | Per-investigation samples, Code 128 labels, ID lookup and rejection/recollection implemented; printer integration is not. |
| Clinic (OPD) | Not implemented; roadmap. |
| Pharmacy | Not implemented; roadmap. |
| Billing and finance | Order totals are displayed; payment, ledger, refunds and cash closing are not implemented. |
| Employees | Not implemented; roadmap. |
| SaaS tenants and roles | One configured organization/admin per server; no user/role onboarding or branch permissions. |

Do not market the roadmap items above as implemented functionality.
