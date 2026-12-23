# CareAxis: seven-fix audit report (23 December 2026)

Local work on top of `a30abb8`. It was tested locally before being committed. All testing used synthetic records on an in-memory server; the live site, its database and real patient records were not touched.

## Summary

All seven audit issues are fixed and have regression tests. The final build passed 220 unit/API tests, 214 browser tests (50 flows and 164 screen states), the type check, 912 layout measurements without page overflow, and 70 screen/theme accessibility checks without findings. Browser testing used Chromium only. Section "Not verified" lists what this audit did not cover.

## The seven issues

| # | Issue | Status | What changed | Proof |
| --- | --- | --- | --- | --- |
| 1 | One failing list emptied other modules | Fixed | Each of the seven shared lists loads, fails and retries on its own. "Empty" appears only after a confirmed empty answer; an old list is marked with its time | 14 browser tests (each list failing alone, two ways); 0 of these passed on the old build |
| 2 | Unsaved forms lost when the session ends | Fixed | Warning before the end; drafts encrypted in the tab; back to the same form for the same user and clinic only; removed after saving, sign-out or 4 hours | Browser tests for patient, dental, expense and sale forms, another user, reload and sign-out |
| 3 | Super Admin overflow on phones | Fixed | Filters scroll in their own box, cards wrap, clinic search added | 276–370 px overflow before, 0 now |
| 4 | Overflow at 360 px | Fixed | Filters, cards and homepage header adapt; hidden tooltips no longer widen pages | 9 of 38 screens before, 0 now, in English and Urdu |
| 5 | "Failed to fetch" and duplicate saves | Fixed | Plain messages, offline/slow/reconnected notices, time limits, retry. After a lost answer CareAxis asks the server what happened before sending again | Browser tests: lost answers, double click, offline, interrupted import; 24 API/unit tests |
| 6 | Tabs without keyboard support | Fixed | Arrow keys, Home/End, reversed in Urdu, linked panels, visible focus | Browser tests on Dental, Pharmacy, Accounting and patient record, English and Urdu |
| 7 | Inconsistent search | Fixed | "Search packages" / "No packages found"; no match is told apart from empty stock; clear buttons | 8 browser tests; 1 passed on the old build |

Some tests also fail on the old build because they look for new text, such as the draft notice; the list, layout and tab tests check behaviour that existed before.

![Phones, before and after](phones-before-after.png)
![Errors and search, before and after](errors-and-search-before-after.png)
![Dark theme and Urdu](dark-and-urdu.png)

## Also found and fixed

- A request asked about after more than an hour could be reported as "not saved" (a flaw in the new protection, found in the security review). The server now answers that it no longer knows, and staff are told to check the list.
- Repeating an interrupted medicine import could add stock twice.
- Arrow keys in Pharmacy were caught by the barcode field; closing a dialog lost the keyboard position.
- The samples panel of an order said "Loading" even after an error. It now shows the error with a retry button.
- Grey text and some dark-theme tabs had too little contrast; small links were under 24 px; one checkbox had no name.
- Pharmacy silently assumed a 10% markup when its settings failed to load. It now shows an error instead.
- The authenticator test could fail when a 30-second window passed during the test. Only the test changed.

## Measurements

| | Before | After |
| --- | --- | --- |
| Main script (compressed) | 206.8 kB | about 137 kB, other pages on demand |
| Code and styles loaded to open the Overview | 816 kB | 535 kB |
| API calls to open the Overview | 13 | 11 |
| Unit/API tests | 169 in 26 files | 220 in 32 files |

The remaining pages are downloaded in the background three seconds after sign-in.

## Modules

"Opens" means it loaded in English and Urdu at 12 widths and in both themes without a script error or page overflow. State-by-state results are in [coverage.json](coverage.json): 197 passed, 12 not applicable, none untested. The state tests found four more defects, listed below the table.

| Module | Result |
| --- | --- |
| Patients, registration, doctors | Opens; failure, search, draft and offline behaviour tested |
| Lab orders, tests, packages | Opens; failure and search tested |
| Samples, results, verification, reports, barcodes | Existing API tests pass; collected, processed, entered, returned, corrected and verified in the browser; sample rejection tested; scanning and printing not tested |
| Dental | Opens; failure, search and drafts tested; teeth and notes saved in the browser |
| Pharmacy stock, import, sale | Opens; lost answers, stock deduction, interrupted import tested |
| Accounting, payments, expenses | Opens; expenses and payments saved in the browser |
| Users, roles, settings | All five staff roles visited 14 pages each; add user and report header saved in the browser |
| Public site, sign-up, sign-in | Opens; sign-in failures and a complete sign-up tested |
| Super Admin | Opens; phone layout, search and error state tested; a clinic suspended and reopened in the browser |

Found and fixed by the state tests:

- A notification opened while the bell was refreshing came back as unread, because the older answer arrived last.
- A dental note or tooth that could not be saved showed its message above the chart, away from the form.
- The server accepted an invalid email address for the lab report header; only the browser checked it.
- The Sell page did not say that there were no medicines in stock.

## Security review

A focused review covered the changed code: the new request check, draft key, session handling and browser storage. The access rules, tenant separation and cross-site check still apply to the new route, and tests confirm that another user or clinic cannot read a stored answer. One flaw was found and fixed (above). Items older than this work:

- **MongoDB driver advisories: fixed after the audit** (GHSA-qmhq-mh7j-xr7c, GHSA-77w5-j825-v4qm, GHSA-c5cf-gf4q-92vj). Mongoose went from 8.24.8 to 9.13.6 and the driver from 6.20.0 to 7.9.1; `npm audit --omit=dev` now reports 0. Records written by the old driver were read and updated by the new one on MongoDB 7.0 and 8.2. While testing, record lists on MongoDB turned out to come back in random order; they now come in the order they were added.
- **Development only:** `npm audit` still lists one critical advisory in Vite (GHSA-p4f5-76q4-ffq7), for a development server open to the network. Here it listens on this computer only (`127.0.0.1`), and it is not part of the live site.
- **Security headers are missing here.** The unmerged branch `claude/optimistic-bardeen-m6zgdg` has a commit titled "Add security headers and update outdated docs". It was not reviewed or merged.

## Limits of the design

- Draft keys and request records are in server memory, like sessions. A restart or deployment drops unfinished drafts and the ability to check a lost answer.
- Drafts need HTTPS (or localhost) to survive a reload. Otherwise they stay in memory only.
- Forms with passwords, Super Admin forms, and the test and package forms are not drafted. After a session ends, those entries must be typed again.

## Not verified — requires manual testing

- Firefox, Safari/WebKit and real phones or tablets; browser zoom (narrow widths were tested instead)
- Screen readers; the Urdu wording by a fluent reader
- Printed paper: labels, 80 mm slips, A4 reports
- The version of the live MongoDB server (tested here: 7.0.24 and 8.2.6)
- Many users at once, large data sets and long sessions
- The live site

## Research

Read on 23 December 2026 through search summaries; the pages and the products themselves were not opened, so this is weak evidence. OpenEMR's guides cover similar lab and dispensary steps but added no design decision.

| Product | What was seen | Used in CareAxis |
| --- | --- | --- |
| [Cliniko](https://help.cliniko.com/en/articles/1023881-write-a-treatment-note) | Notes save themselves and can stay drafts | Drafts for unfinished forms |
| [SimplePractice](https://support.simplepractice.com/hc/en-us/articles/48548474465421-Autosave-for-progress-notes-and-psychotherapy-notes) | Shows when a note was last saved | "Draft kept in this tab at 14:05" |
| [Jane](https://jane.app/guide/security-faq) | Session and privacy controls | Drafts tied to user and clinic |
| [Practice Better](https://help.practicebetter.io/hc/en-us/articles/41912588997275-Working-with-Client-Records-in-Practice-Better) | Client record as one chart; nothing found on drafts | None |
| [Dynamics 365 Commerce](https://learn.microsoft.com/en-us/dynamics365/commerce/pos-offline-functionality) | Till has a full offline mode | Not adopted: offline selling needs approval as a new feature |

The Facebook reel given as a reference was not viewed; the ten states follow the written list.

## Production readiness

Ready for your review and a trial on a staging copy with MongoDB. Before going live: decide on the security headers, check that the live MongoDB server is a supported version, print one of each document, and try one iPhone and one Android phone. Deploy outside working hours, since a restart signs everyone out and drops drafts.

## Run the checks

```powershell
npm test
npm run build
$env:PLAYWRIGHT_DIR="<folder that has Playwright installed>"
node e2e/flows.mjs
$env:E2E_PART="1/4"   # then 2/4, 3/4 and 4/4
node e2e/states.mjs states.json
node e2e/responsive.mjs result.json en
node e2e/quality.mjs quality.json
```
