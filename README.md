# CareAxis

Lab-first clinic and laboratory SaaS prototype built with MongoDB, Express, React and Node.js. Development release, November 2026.

## Run locally

Requires Node 22.12+ and npm. Run `npm install`, copy `.env.example` to `.env`, then `npm run dev`. Open http://127.0.0.1:5173.

Demo login: `demo@careaxis.local` / `CareAxis-demo-2026`. Demo records are fictional and held in memory; restarting the server resets them. The API binds to localhost.

For MongoDB persistence, set `DEMO_MODE=false`, `MONGODB_URI`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` in `.env`. Never commit this file. MongoDB must already be running. This release supports one configured organization and administrator per server; repository queries are tenant-scoped. Full SaaS tenant onboarding, staff permissions and multi-branch access are not yet implemented. Sessions currently expire after eight hours and reset on server restart.

## Implemented

- React workspace with overview, patient search/registration, test catalog and lab-order creation.
- Express API with HttpOnly cookie authentication, login throttling and validation.
- MongoDB storage adapter and isolated demo storage adapter.
- Duplicate patient checks on normalized name + phone. This is a basic duplicate rule; family members can share phones.
- Server-priced orders and guarded Ordered → Collected → Processing transitions with timestamps.
- Sample tracking: each ordered investigation gets its own sample record (investigations never share a container automatically) with a random, permanent ID such as `SMP-7K3M9Q2XRT` that carries no patient information. The sample type is copied from the order snapshot. Collection records the time and the signed-in administrator, cannot be repeated, and an order moves to Collected only when its last sample is collected; the generic status endpoint cannot skip this. Samples can be looked up by scanning or typing the ID (keyboard-style scanners). Orders created before sample tracking keep the original order-level collection step.
- Sample rejection and recollection: a collected sample can be rejected while its order is awaiting collection, collected or processing, with a required category (insufficient volume, wrong container, labelling error, damaged or leaking, delayed transport, other) and reason. The rejected record is kept, a linked replacement sample with a new ID and label is issued, and the order returns to awaiting collection until every investigation has a collected, non-rejected sample. Results kept from a correction round are cleared, with a copy in the order history. Samples cannot be rejected once results are submitted (return them for correction first) or after verification.
- Rejection recovery: a rejection is written in steps across the sample and order records (the storage layer has no multi-record transactions). The sample is first marked "rejection in progress" with its reason, actor, time and replacement ID; while marked it counts as not collected, so the order cannot be advanced on it. If a failure interrupts the steps, the Samples tab offers "Complete rejection" (available one minute after the rejection started, so a request still running is never overtaken) or "Issue missing replacement". Repair is idempotent and safe to retry concurrently: it keeps the original reason, actor and time, issues at most one replacement (its ID is fixed when the rejection starts), and never changes an order in review or verified. See PROGRESS.md for the remaining non-transactional limits.
- Printable sample labels with Code 128 barcodes (JsBarcode), the human-readable ID, patient, MRN, test, sample type and order number. Demo labels are marked as fictional and not for clinical use. Labels print as 58 × 34 mm cut-outs on A4; they are not tuned for a specific label printer.
- Lab result entry, Review and Verified stages, order activity history, server-calculated flags from entered reference limits, and printable verified reports.
- Test catalog administration by the single configured administrator: add tests, edit name/department/sample/turnaround/price (whole rupees, 1–1,000,000, validated on the server), and deactivate or reactivate tests. Codes are permanent and tests are never deleted. Inactive tests cannot be ordered; existing orders keep the test details and price recorded when they were created. Price and detail changes are logged on each test. Demo mode seeds four fictional tests; a MongoDB deployment starts with an empty catalog.
- Doctors: the administrator adds doctors (name, optional specialty and phone) and can deactivate them; they are records; to give a doctor a login, add them as a Doctor user under Administration → Users. A patient can be assigned to a doctor at registration or later, and the Patients list filters by doctor ("My patients" per doctor).
- Pharmacy stock: medicines with strength, form, price, stock, reorder level and optional expiry month. No medicine list is built in: staff import their own list from CSV (Excel → Save As CSV) or add medicines one by one. Quantities are changed with "Set quantity" and a reason; every change and sale is logged. Low-stock items are flagged at the reorder level.
- Pharmacy sales: multi-item sales for a registered patient or walk-in customer, with stock checked and reduced at sale time and prices saved on the sale. If one line lacks stock, lines already taken are put back.
- Accounting: income from lab orders and pharmacy sales, payments received against each bill (cash, card, bank transfer, mobile wallet, other) with amounts due, expenses by category, voiding with a reason instead of deleting, and a summary for today, this month or a custom range with daily totals.
- Workspace navigation: an expandable sidebar (Patients, Clinic, Laboratory, Pharmacy, Accounting) with direct links such as Register patient, Patient analytics, Add doctor, New lab order, Manage tests, Sell medicines, Import medicines, Payments and Expenses. Sign out is in the sidebar and top bar.
- Patient registration page: name, gender, age in years/months/days or date of birth (age is calculated from it), guardian name, optional phone, WhatsApp, email, address, CNIC and passport, and the assigned doctor. Duplicates are refused for the same name and phone or the same CNIC; the form also warns about existing patients with a similar name. After saving, staff can start a lab order or pharmacy sale for the patient.
- Edit patient: from All patients → Edit, every registration field except the MR number and registration date can be corrected; each change is recorded with old and new values. Lab orders and reports already created keep the name they were created with.
- Patient analytics: totals, registrations today and this month, the last 14 days, gender, age groups and patients per doctor.
- Users and roles (Administration → Users): the administrator adds staff accounts as Receptionist, Lab assistant, Doctor, Pharmacist, Accountant or Administrator. Each person signs in with their own email and password (10–128 characters with letters and numbers). The server checks the role on every request; the sidebar only shows what the role can use. Adding a Doctor user also creates the doctor record, so they appear under Clinic → All doctors. Doctors see only patients assigned to them and those patients' orders. Every action records the signed-in user's email. Changing a user's role, disabling them or resetting their password signs them out at once; changing your own password signs out your other sessions. The owner account from server settings (ADMIN_EMAIL / ADMIN_PASSWORD) always stays an administrator.
- Delete patient: permanently deletes only a patient with no lab orders or pharmacy sales (for registrations made by mistake; the MR number must be typed to confirm). Patients with records are archived instead: hidden from lists, blocked from new orders and sales, and restorable from the Archived filter. Only administrators can delete, archive or restore.
- Patient record (open a patient from All patients): details, lab tests with results, medicines dispensed and doctor suggestions. Doctors see only their assigned patients. Pharmacy prices are shown only to roles that can view sales; others (for example lab assistants and doctors) see what was dispensed and when.
- Doctor suggestions: from a patient's record a doctor suggests lab tests (from the test list) and medicines (from stock, or typed in when not stocked) with their own quantity and instructions — nothing is prefilled. Lab assistants see them under Laboratory → Suggested tests and create the lab order from the suggestion; pharmacists see them under Pharmacy → Suggested medicines and dispense from it. Creating the order or sale marks the suggestion Done; doctors can cancel pending ones and follow them under Patients → My suggestions.
- Notifications (bell in the top bar, refreshed every minute): doctors when a patient is assigned to them and when their patient's results are ready for review or verified; lab assistants and pharmacists when a doctor suggests tests or medicines; pharmacists when a medicine drops to its reorder level. Each user keeps the newest 200.
- Dark mode: the top-bar button cycles System → Light → Dark; the choice is remembered in the browser.
- Urdu and English: the language button (top bar and sign-in page) switches the whole interface, with right-to-left layout for Urdu. Patient, doctor, test and medicine names stay as entered; dates and numbers stay in the English format. Most server error messages are shown in English. The Urdu wording should be reviewed by an Urdu-speaking staff member.

## Next milestones

Result correction from review back to processing is supported, with a required reason and prior-value snapshot in order history. Result entry supports qualitative values and optional one-sided limits; flags are derived only from supplied limits. Configurable report identity, label-printer templates, rejection reporting, role-based catalog permissions and price-change approval remain future lab milestones. Analyzer integrations require device specifications. The prototype does not generate clinical results, provide clinical decision support, process payments or dispatch reports.

## Scope from the client brief

| Area | Current state |
| --- | --- |
| Laboratory workflow | Demo supports patient registration, catalog lookup, priced order creation, collection/processing, results, review, verification and printing. The single administrator manages the catalog. Per-investigation samples with Code 128 labels, ID lookup, and sample rejection with recollection are implemented; label-printer integration and analyzer interfaces are not. |
| Clinic OPD | Doctors and patient assignment are implemented; appointments, queue, EMR, prescriptions and referrals are roadmap. |
| Pharmacy | Stock, CSV import, quantity adjustments with history, low-stock flags and multi-item sales are implemented; suppliers and purchase orders, batch/lot tracking, returns and controlled-drug records are roadmap. |
| Billing and finance | Payments against lab and pharmacy bills, amounts due, expenses and range summaries are implemented; refunds, discounts, double-entry ledger, shift/cash closing and invoices are roadmap. |
| Employees | Staff profiles, roles, rosters, attendance, leave and payroll are roadmap. |
| SaaS organization management | One configured organization and administrator per server; tenant onboarding, staff roles and branch access are roadmap. |

This is a development demo, not a production-ready clinical or financial system. See [PROGRESS.md](PROGRESS.md) for the current checkpoint and verification status.

Run `npm test` for API tests and `npm run build` for API compilation and React production bundling. The UI currently uses JavaScript JSX; API uses TypeScript. The compiled web app requires an API reverse proxy to `/api` for deployment. Production deployment, backup/restore, MongoDB integration tests, accessibility review and security review remain outstanding.

## Laboratory display name

Set ORGANIZATION_NAME in your local environment and restart the API to change the workspace name and report header. Blank values use CareAxis Laboratory; names longer than 100 characters are rejected. This display name is public through /api/config. It is current deployment branding, not a historical issuer snapshot: reprinting an older report uses the current configured name.

