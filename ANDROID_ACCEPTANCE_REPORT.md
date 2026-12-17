# FINASTA Mission 5 · Final Android acceptance · 17 December 2026

**BLOCKED — no physical test phone available.** Production v7 activation and real-data use are a no-go. No physical financial failure was observed. Native data persistence and recovery remain unproven.

## Device and identity

Phone model, Android and Expo Go versions are unknown. The installed ADB client at C:/scrcpy-win64-v4.1/adb.exe listed no devices. The operator confirmed no phone was available. The temporary Expo Go tunnel was verified on port 8150 and stopped. No app was launched against the real database.

The [last physical screenshot](C:/Users/User/OneDrive/Documents/ChatGPT/albinbiju/M5-acceptance/android-v7.jpg) showed TEST ENVIRONMENT and /data/data/host.exp.exponent/files/SQLite/finasta-m4-rqhm7rw-test.db at v7, seeded 2026-12-17. The operator reported seeing v6 and pressing Migrate. This establishes the last observed identity, not the present phone state. There is no retained physical v6 snapshot.

- Finasta-M4-Android uses finasta-m4-android-test.db and marker m4.synthetic.1. It is a different project. Its desktop regression used a new disposable directory.
- Finasta-M4-rqhm7rw uses marker m4.synthetic.rqhm7rw. Android manifest slug finasta-m4-rqhm7rw, app version 1.0.0, versionCode 2, SDK 58, Expo Go host host.exp.exponent. Source pin a55b7d2878f1b11f593952334f6a01e573cf00985e683175b13828be913ae6e1. The host version and installed bundle hash are unverified.
- src/m4-panel.tsx binds SQLiteProvider to the fixed replay filename. src/core/database/m4-identity.ts checks the directory, path and PRAGMA database_list, disallows additional disk attachments and restricts copy names. src/m4.ts checks the marker on populated files, seeds empty storage at v6 and validates existing v7 via initializeDatabase. No production fallback was found. The replay Hermes export contained all three pinned names and database_list, with neither finasta.db nor the older test filename.
- The main project has a different startup path. Its normal provider targets finasta.db and can migrate on launch. Do not use it for inspection. See [production runbook](PRODUCTION_MIGRATION_RUNBOOK.md).

## Physical acceptance matrix

| Check | Expected | Actual and evidence | Status |
|---|---|---|---|
| Historical identity | TEST, replay v7, four accounts | Prior phone image matches | PASS |
| Current identity | Same file, fixture and v7 | No device for live reading | BLOCKED |
| Cold restart | Same balances, principal, history and version after force-stop | No physical relaunch | BLOCKED |
| Background / foreground | Unchanged totals, no extra postings | No device session | BLOCKED |
| Navigation | All modules open and return Home consistently | No device session | BLOCKED |
| Hardware and gesture Back | Correct stack, no duplicate screens | No device session | BLOCKED |
| Keyboard and submission | Decimal entry, validation and dismissal | No device session | BLOCKED |
| Native backup | Separate SQLite image, verified identity and integrity | Last reported message was startup verification only | BLOCKED |
| Native restore | Independent v7 reopen and reconciliation | No restore success message or native SQL record | BLOCKED |
| Financial reconciliation | Reports, balances and history agree after restart | Historical panel totals only | BLOCKED |
| Offline | Loaded workflows persist without network | Desktop service simulation only | BLOCKED |

To close the physical gaps, confirm the exact TEST banner and marker first. Stop on mismatch. Record balances, dated reports, debt totals and history. Background and resume, force-stop the test host and reopen the same replay. Compare again. Visit Home, Accounts, Activity, Transfers, Budgets, Savings, Commitments, Income Plans, Analytics and Debts, then Home. Exercise Back, numeric validation without posting, and offline operation. Use Return to M4 checks and compare the same totals.

Verify backup and restore calls Expo SQLite backupDatabaseAsync, with finasta-m4-rqhm7rw-backup.db and finasta-m4-rqhm7rw-restore.db as separate targets. src/m4.ts verifyCopies checks identity, diagnostics, rows, account totals and reopened principal and pending state. Existing nonempty targets are compared without overwriting. A successful check alone does not prove a new copy was created if an old matching image exists. Capture target identities, creation or reuse and the exact restored-v7 success message. Compare the computed EMI schedule separately. An empty pending queue cannot demonstrate recovery of an outstanding request. Expo Go reload may need Metro, so independent offline launch requires an embedded build.

## Financial reconciliation

Amounts in rupees. Desktop smoke used a new isolated copy. The last phone image corroborates its starting visible amounts only. The report window is 8–17 December 2026, excluding the older ambiguous entries and formal EMI.

| Measure | Starting desktop | Final desktop |
|---|---:|---:|
| Cash | 2,450 | 2,950 |
| Original bank | 13,975 | 13,975 |
| Acceptance Bank | 10,000 | 13,460 |
| Available combined | 26,425 | 30,385 |
| Credit | Unknown | Unknown |
| Income / expense | 5,000 / 250 | 5,060 / 250 |
| Principal owed / receivable | 0 / 0 | 5,400 / 1,500 |
| Formal remaining scheduled amount | 498 | 498 |
| Posted transfer sum | 500 | 1,000 |
| Current budget / spending | 1,000 / 250 | 1,000 / 250 |
| Savings / goal | 400 / 2,000 | 400 / 2,000 |
| Transactions / personal operations | 6 / 0 | 17 / 11 |

The formal ₹525 payment covered ₹510 on the first installment. ₹12 was allocated to the second, leaving ₹3 unapplied. The second installment had ₹10 interest and ₹2 principal paid. A separate four-period fixture preserved carry-ins of ₹900 and ₹1,800 and full calculated EMI schedules across migration and restore.

Pre/post diagnostics passed. Borrowing ₹5,000, repaying ₹2,000, lending ₹3,000 and collecting ₹1,000 affected principal without changing reports. Mixed repayment ₹1,100 added ₹100 expense, later reversed. Mixed collection ₹560 added ₹60 income. The transfer was neutral. Reversing dependent payments allowed opening correction to ₹5,500 while preserving originals. Both historical overpayments were rejected. Ten confirmations and recovery produced one ₹100 debit. Final net ₹4,810. The restored pending ₹10 collection was retried twice on a separate copy, yielding a single new movement.

## Verification evidence

[Mission 5 evidence folder](C:/Users/User/OneDrive/Documents/ChatGPT/albinbiju/M5-acceptance) contains the earlier report as M4-original.md and the following new results.

- regression.log 139/139 and isolated.log 4/4, zero skips and failures. The service scenarios below are separate from these counts.
- Main and replay TypeScript passed. Android Metro and Hermes exports passed for both, with entry-9fea8c38f531ea639a57ddbf01089488.hbc and entry-91b5cc1292d03ecd0926670574c254b6.hbc respectively. No installed Android build was tested.
- Standalone ESLint unavailable. Expo lint failed its ESLint >=8.57.0 prerequisite. No dependencies installed.
- trial2.log and run-PiDK3W show the v7 marker inside an interrupted transaction, exact v6 recovery, safe retry, duplicate migration rejection, repeated initialization and v7 backup/restore. schedule.log and run-z0LjFj show v6 backup and restore with both copies independently migrated.
- audit.json verifies nine isolated files, all integrity checks OK and no foreign-key errors. Both v7 trios matched across 28 tables. The historical backup intentionally remained v6. financial.log and run-q86bQl/matrix.json contain before/after IDs and amounts. draft.log records restored retry. offline.log records zero network calls and 12 persisted transactions. Desktop process interruption is not Android force-stop evidence.

## Findings and release decision

- Critical release blocker · No current native recovery or persistence proof. No confirmed critical financial defect in the desktop results.
- High operational risk · Normal startup can upgrade the live file. A protected backup, independently validated restore and safe separate candidate selection have not been established for production. The M4 tools cannot operate on production.
- Low tooling issue · ESLint missing. No app defect requiring a code correction was reproduced. The prior fixed-workload restriction remains in the older scripted M4 project, excluded from manual acceptance.

Continued development and isolated synthetic Android use are supported after identity verification. Real-data backup planning is supported. Actual backup, real-data testing, production migration and general release remain on hold.

## Preservation

Branch main at 1706f84b5852593535d29194c10d471fbde1bd31. Initial 44 modified, 6 untracked. Final 44 modified, 7 untracked. Existing untracked ANDROID_ACCEPTANCE_REPORT.md updated after preserving its previous contents. PRODUCTION_MIGRATION_RUNBOOK.md is new. No staged files. See initial.txt and final.txt. No accounting, schema, initialization, UI or dependency changes. Production finasta.db was never opened, including for metadata. No live backup, migration, restore, publication or Git write.

