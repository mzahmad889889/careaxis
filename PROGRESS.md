# CareAxis development checkpoint — 12 November 2026 (rejection recovery)

Primary source project: `C:\Users\HP\Documents\Codex\2026-11-06\hi\outputs\clinic-saas`.
Repository: private GitHub repo `mzahmad889889/careaxis` (default branch `main`).

## Current demo scope

CareAxis is a lab-first demonstration built with React/Vite, Express/TypeScript and MongoDB/Mongoose, with an in-memory demo adapter. The end-to-end slice covers login, patient registration and directory, catalog administration, priced lab orders, per-investigation sample collection with barcode labels, processing, result entry, review with return-for-correction, verification, order history and printable reports. Demo records are fictional and reset when the server restarts.

This is not a production clinical system and not the complete clinic SaaS in the client brief. It supports one configured organization and one administrator per server. Tenant-scoped storage is present, but tenant onboarding, staff accounts and permissions, and branch management are not implemented.

## Verification (this checkpoint)

- `npm test`: 15 files, 90 tests passed (API tests including patient registration, doctors, pharmacy stock and sales, accounting, public configuration and per-visitor login throttling; plus Code 128 and medicine CSV parsing tests).
- Rejection recovery: a test store injects a failure at each write of a rejection (marker, order move, re-check move, final mark, replacement) and runs concurrent repairs, a repair racing a slow original request, and status changes landing mid-rejection. Removing each guard in turn (lease, post-move re-check, marker undo, duplicate-as-success) makes at least one of these tests fail.
- Rejection recovery UI: the normal rejection flow was re-checked against the demo API; the "rejection in progress" and "replacement missing" states were rendered in the browser with substituted responses (they cannot be produced in demo mode without fault injection), including at a true 375 px width. A bug that hid sample-action error messages after a failed collect/reject/repair was found and fixed.
- `npm run build`: API TypeScript compilation and Vite production build passed.
- Browser walkthrough in demo mode: order with three investigations (two sharing a sample type) created three separate samples; partial collection kept the order awaiting collection; the generic status endpoint was refused; scanning/typing a sample ID opened the order; collecting the last sample moved the order to Collected. Rendered barcode bars matched the tested encoding.
- Rejection walkthrough in demo mode: a collected sample was rejected from the Samples tab (category and reason required); the record stayed visible with its reason and replacement link, the order returned to awaiting collection, the replacement label printed with a recollection marker while the rejected label was withdrawn, and collecting the replacement moved the order back to Collected. Checked at a true 375 px width with the reject form open (no horizontal scroll).
- Phone width: checked at a true 375 px viewport (same-origin frame) — no horizontal page scroll. A pre-existing overflow from the hidden table header was fixed.
- Print: label layout was checked by applying the print stylesheet on screen at A4 width (58 × 34 mm labels, no clipped content). The browser's native print dialog and output on a physical label printer were not tested.
- Not verified: scanning printed labels with a hardware scanner.

## Plans

Basic (Rs. 3,000: clinic, laboratory), Pro (Rs. 5,000: every module), Premium (Rs. 15,000: every module and multiple branches) and Custom (Rs. 1,500 per module, never more than a plan with the same modules), plus a one-time Rs. 20,000 installation fee. The super admin can change all prices. Apart from adding branches, a plan is only a record: it does not switch any feature on or off. Workspaces without a chosen plan are on Pro.

## Branches

- Shared by the clinic: patients and their medical history, medicine names and prices, tests, packages, treatments, doctors, logo and plan. Separate per branch: stock, sales, lab orders, samples, visits, bills, payments, expenses, suggestions and stock movements.
- A record without `branchId` belongs to the main branch, so existing data needed no conversion. The main branch's stock stays on the medicine; other branches keep theirs in `branchStock`.
- The browser names the branch of each request in `X-Branch`; the server checks it against the user (`branches.ts`). Administrators can also view all branches together, but must choose one to add records.
- Staff have one or more branches (none saved: the main branch). Another branch's prices are never sent to them; the medical history is. A doctor follows their own patients' tests in every branch.
- Stock is transferred from the open branch, with a movement in both. One expiry date is kept per medicine and branch: the earliest.
- A clinic that leaves the Premium plan keeps its branches and cannot add new ones. Branches cannot be deleted.
- Tests: `apps/api/src/branches.test.ts`, `node e2e/branches.mjs`, and `E2E_BRANCHES=1` (or `all`) with `responsive.mjs` and `quality.mjs`.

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
- Rejection is not atomic across records. Guarded: a failure at any write leaves either nothing changed, a "rejection in progress" marker, or a rejected sample without its replacement; the repair action completes these, keeps the original reason/actor/time and creates at most one replacement. Remaining limits, stated precisely:
  - A status change (manual collection step, auto-advance after a collection, or results submission) whose completeness check finished *before* the marker was written can still commit afterwards. If it lands while the rejection is moving the order back, the rejection moves it back again (bounded retries) or, if the order reached review/verified, removes its own marker and returns 409. If such a results submission lands after the rejection finished, the order can be in review with a rejected sample; repair will not change it. Returning the results for correction and then using "Return order to collection" recovers it.
  - A "rejection in progress" marker blocks the order until the request finishes or a repair completes it after one minute. A request that takes longer than one minute can be completed by a repair in parallel; the steps are idempotent, so this does not create a second replacement.
  - The guards rely on single-record conditional updates (status checks). Both stores are tested; the MongoDB tests need a local server (`MONGO_TEST_URI`, see README).
  - Lease timing uses the server clock.
- Rejection reasons are not yet reported or analysed (for example per collector or per category).
- Labels are laid out for A4 cut-outs, not for a specific label printer or label stock.
- If an order request fails part-way, unused sample records can remain without an order; they cannot be collected. A tracked order whose sample records are missing cannot reach Collected.
- Sample lookup and collection scan all samples of the organization in application code; this needs an indexed query before large data volumes.
- The JsBarcode library adds about 80 KB to the web bundle because it includes all of its barcode formats.

## Doctors, pharmacy and accounting (13 November 2026)

Implemented as described in the README. Known limits:
- Doctors do not sign in; there is still one administrator account, so every signed-in user sees all patients.
- No medicine list is built in. Medicines come from the laboratory's own CSV import or manual entry; the CSV importer accepts .csv only (save Excel files as CSV).
- A multi-item sale and its stock changes are separate records with no shared transaction: lines are taken one by one and put back if a later line fails. A server failure in the middle could leave stock reduced without a sale; stock history shows every change for checking.
- The amount due is checked when a payment is recorded; two payments entered at the same moment for the same bill could together exceed it. Void one if that happens.
- Accounting has no refunds, discounts, invoices, ledger or cash closing yet. Lab income is counted when the order is created.
- Browser walkthrough (demo mode): doctors, patient assignment and doctor filter, CSV import with an invalid row, set quantity with history, a two-item sale with part payment, payment recording and voiding, expenses, summary totals, Manage tests, and all main pages at 375 px width.

## Navigation and patient registration (13 November 2026)

- Sidebar groups with direct links; older page links (#doctors, #lab-orders, #test-catalog, #reports, #pharmacy, #accounting) still open the right page.
- Full-page patient registration with optional contact and identity fields and age by years/months/days or date of birth. Patients without phone or CNIC cannot be checked for duplicates automatically; the form shows similar existing names instead.
- Patients can be edited from All patients → Edit (every registration field except the MR number and registration date). Each edit records the changed fields, old and new values, the user and the time. Existing lab orders and reports keep the patient name they were created with. Two people saving the same patient at the same moment: the later save wins (both are in the change history).
- Browser checks: registration with date of birth, duplicate-name warning, "same as phone" WhatsApp, CNIC formatting, next-step actions, every sidebar link, analytics, and 375 px width.

## Users, roles and patient delete (13 November 2026)

- Staff accounts with six roles and server-side permissions per route (routes without a rule are administrator-only). Doctor users get a linked doctor record and see only their assigned patients and orders. Actions record the signed-in user.
- Patient delete only when the patient has no lab orders or pharmacy sales; otherwise archive and restore.
- Verification: `npm test` 16 files, 101 tests passed (including role permissions, doctor scoping, session revocation on role/status/password changes, delete/archive/restore); `tsc` clean; `npm run build` passed.
- Browser checks (demo mode, local only): add a Doctor user and see them in All doctors; lab assistant, pharmacist and doctor sign-ins show only their areas; Users page blocked for non-admins; archive a patient with an order, restore it, permanently delete an unused patient; change password; 375 px width of the Add user dialog.
- Fixed during checks: the web request helper sent DELETE as GET (delete returned 404); dialogs without a form element did not focus their first field.
- Known limits: sessions are kept in server memory, so a redeploy or restart signs everyone out; when two people edit the same patient at once the last save wins; delete checks for records and then deletes in two steps, so an order created in that instant could be left without its patient; MongoDB is not covered by integration tests.

## Patient record, doctor suggestions, notifications, dark mode and Urdu (13 November 2026)

- Patient record page with lab history and results, pharmacy history and suggestions; role-shaped data from `GET /api/patients/:id/record`.
- Doctor suggestions (`suggestions` records, one per tests/medicines part) completed by a lab order or sale created from them; cancel by the doctor.
- In-app notifications stored per recipient as a type plus parameters, so the text follows the reader's language.
- Dark theme (system, light, dark) and a full Urdu interface with right-to-left layout.
- Verification: `npm test` 17 files, 109 tests passed (8 new: suggestions, scoping, completion, cancel, record price hiding, assignment/results/low-stock notifications, read isolation); `tsc` clean; `npm run build` passed.
- Browser checks (demo mode, local only): doctor suggests a test and a medicine from the record; lab assistant gets the notification, creates the order from the suggestion, and it shows Done; pharmacist dispenses from the suggestion (sale prefilled); Urdu with right-to-left on sign-in, record, notifications and every main page with no script errors; light/dark switch; 375 px phone width in Urdu.
- Fixed during checks: renaming local variables that would have hidden the translate function; dropdown options whose stored value would have become the Urdu word; language switch defined after the sign-in screen's early return.
- Known limits: the Urdu wording is machine-written by the developer and needs review by an Urdu speaker; dates use the English format; most server validation messages are English; notifications arrive within about a minute (polling, no push); two people creating an order from the same suggestion at the same instant could both succeed (only one is linked).

## Clinic sign-up, separate workspaces, subscriptions, settings and search (13 November 2026)

- Workspaces: every record is stored under the signed-in user's workspace. A store wrapper swaps the default workspace id for the user's own, so existing modules are unchanged; it refuses to run outside a signed-in request. Platform records (email index, workspaces, plans, logos) live under a separate `_platform` namespace. The existing workspace and its accounts keep working unchanged.
- Sign-in: an email index maps each email to its workspace; accounts created before workspaces existed are found in the default workspace, and their emails cannot be claimed by a new sign-up.
- Verification: `npm test` 18 files, 117 tests passed (8 new: sign-up and trial, record isolation between workspaces, unique emails, older-account emails, validation including fake and SVG logos, account-owner protection and profile edits, platform-owner-only plans and approvals, expired-trial limits with payment and rejection); `tsc` clean; `npm run build` passed.
- Browser checks (demo mode, local only): owner sets two test plans; 3-step sign-up with a logo and a test JazzCash reference; new workspace opens empty with its logo and name; search finds pages; Settings shows profile, password and the payment under review; owner approves the payment and the clinic becomes Active; 375 px phone width.
- Fixed during checks: overview and printed reports used the server's default lab name instead of the workspace's; the search box made the top bar wider than a phone screen.
- Known limits: payments are checked by hand (no payment gateway); the sign-up limit (5 per network per hour) and sessions are kept in server memory; no email verification or password-reset email yet; a workspace cannot be deleted from the app; every request from a sign-up workspace reads the workspace list (fine for a small number of clinics).

## Public home page (13 November 2026)

- Landing page for signed-out visitors with sign-in and sign-up routes (#signin, #signup) and browser Back support; links to app pages go to sign-in.
- Content describes only built features; pricing reads the plans and trial length from the platform settings.
- Checks (local browser): 1440 px, 1024 px and 375 px with no horizontal scroll; phone menu; Urdu right-to-left in dark mode; plan cards; Sign in, Home and Back. Scroll fade-in is skipped with reduced motion and never hides content if scripts fail.
- Fixed during checks: plans loaded after the page appeared stayed invisible (fade-in did not see them); section titles hidden under the sticky header when using the menu links.

## Pharmacy discounts and invoice import (17 November 2026)

- Medicines carry a default discount % (0–100); sale lines use it or a per-line percent; totals are calculated on the server in paisa.
- Import preview is editable; rows to check are highlighted; existing medicines can be skipped or topped up ("New stock received", reason "Imported") with updated price and discount.
- The 12 supplier invoices of 12 Nov 2026 were transcribed into imports/pharmacy-stock-12-nov-2026.csv (not committed; *.csv is ignored): 580 medicines, 1,547 units. Each line was checked against the invoice amount; 28 rows carry a review note.
- Verification: npm test 18 files, 120 tests passed (new: discount defaults, per-line override and validation; import top-up and skip; CSV discount/check columns). Browser (demo, local): the file loads with 28 rows to check, imports 580 medicines with 0 errors, and a sale applies 13% and a 5% override correctly.
- Known limits: medicines whose invoice name had no form word are imported with form "Other"; strength is left inside the name.

## Starter medicine list (17 November 2026)

- Owner-published starter list (copied from the owner's active stock, quantities excluded) stored in the platform namespace; seeded into new workspaces at sign-up (best effort) and loadable by existing workspaces.
- Verification: 18 files, 121 tests passed (new: owner-only publishing, seeding with stock 0, load once without changing existing medicines, removal). Browser (demo, local): published 580 medicines; a new sign-up started with 580 at stock 0; an older clinic added the 580 from the Pharmacy button.
- Known limit: medicines start at stock 0, so they show as low stock until each clinic sets its quantities.

## Sell price, barcode scanning and thermal receipts (17 November 2026)

- Medicines gain sellPrice (null = retail + markup) and barcode (unique per workspace); pharmacy settings hold the markup (default 10%, 0–500). Sales price at the sell price on the server and keep retailPrice on each line. Starter lists carry barcodes.
- Verification: 18 files, 123 tests passed (new: markup and hand-set sell price, markup validation and reset, barcode lookup and uniqueness). Older pharmacy, accounting and clinical tests now set markup 0% explicitly because they test discounts and accounting rather than markup. Browser (demo, local): stock shows retail and sell price and barcodes; scanning added one line, a second scan raised the quantity to 2, an unknown code showed a message; sale total matched the server (Rs. 1,073.11); the receipt rendered at 80 mm.
- Known limits: printing goes through the browser print dialog (choose the thermal printer once; most browsers remember it); no direct ESC/POS driver or automatic cash-drawer kick; camera scanning is not included.

## Super admin console and automatic starter list (18 November 2026)

- Super admin console on its own link (`/#superadmin`) with two-step sign-in: owner email and password, then a TOTP code (RFC 6238, SHA-1, 30 s, ±1 step, replay refused, set up on first sign-in; only one set-up can finish). Separate in-memory session (2 h, cookie `careaxis_sa` limited to `/api/superadmin`), cross-site writes refused, 5 failures per address per 15 minutes. Recovery with `SUPERADMIN_RESET_2FA=true`.
- Manages every clinic (suspend/lift with reason, payments), every user (disable, new password; password hashes never returned), plans/sign-up and the starter list. The Platform pages were removed from the clinic app; clinic sessions get 401 on the console API.
- Built-in starter list (580 medicines generated from the supplied invoices, prices and discount only) loads automatically into new clinics and once into any empty pharmacy; a marker record stops double loading, also for simultaneous first visits.
- Suspended clinics were signed out and refused; from 28 November 2026 they are view-only instead. Sign-in time is recorded as lastLoginAt.
- Verification: 18 files, 127 tests passed (new: automatic starter load, console sign-in with wrong/reused codes and throttling, clinic cookie refused, single set-up, user and clinic management, suspension). tsc clean; build passed. Browser (demo, local): authenticator set-up and sign-in, Overview, Clinics and All users tabs; a new sign-up got 580 medicines at stock 0; the empty main workspace filled on first visit.
- Security review (focused): fixed a set-up race where a second set-up started within 5 minutes could replace a saved authenticator. Known limits: the console uses the same password as the main workspace owner (the authenticator code is the second factor); if `SUPERADMIN_RESET_2FA=true` is left set, the authenticator is removed on every restart; sessions are in memory and end on restart; behind a proxy, `TRUST_PROXY` must be set or all visitors share one attempt limit.

## Laboratory test list, packages and doctor fee (24 November 2026)

- Starter lab list (26 tests, 7 packages, names only from the clinic's PDF) loads once per workspace on its first catalog, package or order request. Prices empty, sample type and turnaround "Not set"; no reference limits or units. Existing tests with the same name are reused and keep their prices. A marker record is written last so an interrupted load finishes later; simultaneous first requests share one load.
- Packages (`/api/lab-packages`): name, own price, 1–20 tests, active; admin-managed, viewable by roles that can see the catalog. Orders take `testIds` and `packageIds`; tests inside a chosen package are snapshotted at price 0 with the package id, the package price is charged once, and overlapping packages run a shared test once. Unpriced single tests and packages are refused.
- Doctor fee (whole rupees, 0–1,000,000) on doctors; fee bills (`visits`) at registration and per later visit, with a per-minute duplicate guard, payments, accounting income ("doctor") and amounts due, and void (only without payments). Fees hidden from lab, doctor and pharmacy roles.
- 80 mm doctor fee slip and lab order slip (escaped HTML, printed from a hidden frame).
- Verification: 19 files, 133 tests passed (6 new: starter load without prices or clinical values, reuse of an existing CBC with its price, package ordering and pricing, package validation and roles, fee bills with accounting, payment and void, fee visibility by role). tsc clean; build passed. Browser (demo, local): doctor with Rs. 800 fee; registration dropdown shows the fee; bill created, fee received, slip printed (captured); package price set on its card; order with Dengue NS1 + CBC and Thyroid Profile totalled Rs. 4,200 with CBC shown as included and 3 samples; lab slip printed (captured); Accounting showed doctor fees Rs. 800; Manage tests shown in Urdu.
- Known limits: LFT, RFT and Lipid Profile contents are a proposal to be confirmed by each lab; sample types and turnaround must be filled in per test; slips use the browser print dialog; a fee bill is not created automatically when a doctor is assigned after registration (use the slip button on the patient list).

## Counter checkout with doctor fee, lab bills and % / Rs. discounts (25 November 2026)

- `GET /api/patients/:id/bills` (payments.view): unpaid doctor fee and lab bills with total, discount, paid and due. `POST /api/checkout` (payments.record; medicines also need sales.create): checks every bill, discount and amount first, then saves the sale (stock), the bill discounts and one payment per bill/sale (bills first), sharing a CO- receipt number.
- Medicine lines take `discountType` percent (default, as before) or amount (rupees, not more than the line). Orders and fee bills store `discount`, `discountType`, `discountValue`, `discountBy`, `discountAt` and a discount history; accounting income and dues use total − discount. Fee and lab slips show the discount.
- Verification: 20 files, 138 tests passed (5 new: bills list, combined checkout with percent and rupee discounts and accounting totals, nothing saved when a discount or amount is invalid, bills-first allocation and replacing a discount, roles and workspace isolation). tsc clean; build passed. Browser (demo, local): patient with Rs. 1,000 doctor fee and Rs. 800 lab bill; 10% off the fee, Rs. 100 off the lab bill, a medicine with Rs. 15 off; total Rs. 1,750 received; receipt captured; Accounting showed doctor 900, lab 700, pharmacy 150, nothing due.
- Known limits: if the amount received is more than the total including medicines, the sale is saved first and the request reports the error (the screen does not allow this); two staff paying the same bill at the same moment could overpay it (void one payment); there is no limit on how large a discount staff can give (up to the amount due), but each is recorded with the staff member's email.

## Other charges such as Nursing (25 November 2026)

- `POST /api/checkout` takes `charges` (up to 20: description 2–80 characters, amount up to 1,000,000, optional % or Rs. discount). Saved as one `charges` bill (SVC-) with its lines; paid after doctor fee and lab bills and before medicines; accounting income `services` and amounts due; payments accept source type charge.
- Verification: 20 files, 139 tests passed (1 new: charges with discount, walk-in unpaid charge then paid, invalid charges save nothing). tsc clean; build passed. Browser (demo, local): walk-in Nursing Rs. 500 less 10% = Rs. 450 paid; receipt captured; Accounting other charges Rs. 450.
- Known limits: a charge bill made by mistake cannot be voided yet (record the correction with a matching expense or ask for a void option); charge names are free text with suggestions, not a managed price list.

## Subscription status and read-only mode (28 November, merged 1 December 2026)

- Super admin sets a clinic to active, free trial (days editable, 1–366) or suspended. Suspended and expired clinics can sign in and view; the server refuses changes with 402 until dues are paid. Added at the merge: choosing Active never shortens time already paid, and a stopped workspace checks every minute and opens by itself once renewed.
- The same merge brings in lab report templates and report settings. Their starter reference values are described in the code as transcribed from Central Care Clinic's report PDFs; they still need confirming by a qualified laboratory professional.

## One-screen test report (1 December 2026)

- `POST /api/lab-reports` saves a lab order with results entered; repeats of one request create one report; only reviewers can verify.
- Templates compared with the laboratory's PDFs. LFT, RFT, Lipid Profile and new SBR package follow the forms unless the clinic edited them. The quantitative CRP reference had no source form and was removed unless edited.
- Verification: 23 files, 156 tests passed; tsc clean; build passed. Browser (demo, local): CBC entered from Manage tests, verified and printed (captured); lab assistant Lipid Profile marked awaiting verification.
- Known limits: skips barcoded sample tracking; not printed on real printers; signatures and heading are set per clinic.

## Stock income in Accounting (1 December 2026)

- Accounting opens on Custom (month start to today) and shows stock sold in the range, stock in hand at sell and retail price (active, unexpired, before discounts), and the profit in that stock (sell − retail). Cards for the medicines sold in the range show retail price (treated as the purchase price), sell price after discounts, and profit (sell − retail).

## Doctor categories and dental billing (8 December 2026)

- Doctor specialty is chosen from a category list (or typed under Other); a category naming dentistry makes the doctor's patients dental patients.
- Dental treatments (`/api/dental/treatments`, 19 from the clinic price list: promo price charged, earlier price kept for the saving; Surgical Extraction priced 7,000–12,000 by staff; Bridge by crown type per unit). Checkout takes `dental` lines only for a dentist's patient and saves one DEN- bill per receipt; accounting income `dental`, amounts due and bill discounts work like other bills.
- Verification: 24 files, 162 tests passed; tsc clean; build passed. Browser (demo): dentist added from the form, dental patient billed Scaling, Surgical Extraction at 9,000 and 3 Zirconia bridge units with 10% off = Rs. 57,900; receipt showed Rs. 21,600 saved; Accounting showed dental income.
- Known limits: offers such as 10% off bridges of 3+ units and instalments are given by hand (discount, part payment); no tooth chart or treatment notes.

## Tooth chart and treatment notes (8 December 2026)

- `/api/patients/:id/dental` (view), `PUT .../dental/teeth/:tooth` and `POST .../dental/notes` (patient's dentist or administrator; patient must be assigned to a dentist and not archived). FDI numbers validated; chart saved with a revision guard and a change history; notes are append-only. Checkout dental lines accept optional teeth.
- Verification: 25 files, 166 tests passed; tsc clean; build passed. Browser (demo): tooth 36 set to Decayed with a note, 46 to Missing, note added for 46, billed filling on 36 shown in the history; Sell screen refused tooth 19 and printed Teeth 26 on the receipt.
- Tooth surfaces (added the same day): M, O, D, B, L per tooth with Decayed, Filled or Fractured, drawn in the chart with mesial toward the midline; surface changes are kept in the history.
- Known limits: a wrong note is corrected by adding a new note.

## Overview charts (8 December 2026)

- `GET /api/dashboard?tzOffset` returns only the sections the role may see (patients.view, orders.view, accounting.view, sales.view; doctors scoped to their patients). Charts are plain SVG (no library), drawn at their on-screen width, with crosshair or per-bar tooltips, keyboard focus, legends, direct labels and hidden tables. Series colours were checked with the data-visualisation validator on both themes (CVD and normal-vision separation pass; orange is under 3:1 on white, so values are labelled and tabled).
- Verification: 26 files, 169 tests passed (2 new); tsc clean; build passed. Browser (demo): all five charts in dark and light mode, phone width without sideways scroll, tooltips and whole-number axes checked.

## Remaining / roadmap

- Rejection reporting, label-printer templates, configurable organization/report identity and analyzer integrations.
- Finer roles (for example separate collection, technician and pathologist roles), organization onboarding, branch controls and production-ready audit operations.
- Clinic OPD/appointments/EMR, pharmacy stock and dispensing, unified billing/ledger/refunds/cash closing, and employee/attendance/payroll features from the supplied brief.
- Deployment hardening, backup/restore, accessibility review and a production security review.

## Known differences from the supplied brief

| Brief area | Current state |
| --- | --- |
| Lab catalog, orders, results and reports | Demo workflow implemented; the single administrator manages the catalog. |
| Sample barcoding and tracking | Per-investigation samples, Code 128 labels, ID lookup and rejection/recollection implemented; printer integration is not. |
| Clinic (OPD) | Doctors and patient assignment implemented (doctors are records, not logins); appointments and EMR are roadmap. |
| Pharmacy | Stock, CSV import, audited quantity changes and multi-item sales implemented; suppliers, purchasing, batches and returns are roadmap. |
| Billing and finance | Payments, amounts due, expenses and summaries implemented; refunds, ledger and cash closing are roadmap. |
| Employees | Not implemented; roadmap. |
| SaaS tenants and roles | One configured organization/admin per server; no user/role onboarding or branch permissions. |

Do not market the roadmap items above as implemented functionality.

## Laboratory branding update

The workspace and report header now use ORGANIZATION_NAME from deployment configuration, with a CareAxis Laboratory default. The public config response contains only demo mode and the display name. Historical issuer snapshots and editable organization settings remain future work.


## Overview date range and dental add buttons (8 December 2026)

- `GET /api/dashboard` accepts `from`/`to` (YYYY-MM-DD, validated, at most 366 days; default the last 14 days). Results come in `buckets` by day (up to 31 days), week (up to 186) or month; all sections, including lab order stages and top medicines, are limited to the range. Role checks are unchanged.
- The Overview has a range bar (Last 7/14/30/90 days, This month, Custom). The preset is remembered in this browser; custom dates are not. Invalid ranges show a message and dim the charts.
- Dental: Add treatment and Add package buttons in each list header (admins only); the form preselects the type.

## Accounting charts and Dental sidebar link (8 December 2026)

- Accounting → Summary has charts that follow its date range: billed vs received (line), income by source, expenses (columns), received by method and expenses by category (bars; these replace the two text lists). Presets: Today, Last 7/30/90 days, This month, Custom (still the default, from the 1st of the month). Charts are built in the browser from the summary's daily totals and grouped by day, week or month with the same rules as the Overview. No API change.
- Fixed: the line chart broke for a one-day range (Today, or the same From and To).
- Sidebar: Dental → Add treatment (admins only) opens the treatment form; closing it returns to the list.
- Known gap (unchanged): the header Refresh button does not reload the Accounting summary; changing the range does.

## Dental tabs (8 December 2026)

- The Dental page shows Treatments and Packages as two tabs with counts; the header Add button follows the open tab, and search filters within it.

## Seven audit fixes (23 December 2026)

- Shared lists load, fail and retry separately (`resources.js`); no page says "empty" before a confirmed answer.
- Unfinished forms are kept encrypted in the tab for the same user and clinic (`drafts.js`), with a warning before the session ends.
- Create requests carry a key; after a lost answer the app asks `POST /api/requests/:key/resolve` before sending again (`api.js`, `idempotency.ts`). Records are in memory and end with a restart.
- Loading, error, offline, slow, no-match and draft states share `states.jsx`. Tabs work with the keyboard, also in Urdu. No page overflows from 320 px up.
- Pages are loaded on demand. Browser tests are in `e2e/` (Playwright is not a project dependency).
- Every screen's states (empty, loading, slow, offline, error, no match, denied, session ended, invalid, success) are tested in `e2e/states.mjs`.
- Results, open items and what was not verified: [audit report](docs/audit-2026-12-23/REPORT.md).
