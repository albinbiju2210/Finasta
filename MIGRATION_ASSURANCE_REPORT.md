# FINASTA migration assurance · 17 December 2026

**CONDITIONALLY VERIFIED** for v6 to v7. **Inconclusive** for the specific phone's migration history. **DESKTOP VERIFIED** for synthetic backup and restore. No physical migration, backup or restore was performed.

## Provenance and identity

The handset report of finasta-m4-android-test.db at v7 matches expected post-migration summary values for m4.synthetic.1. Cash ₹2,450 and bank ₹13,975 sum to ₹16,425. Credit unknown, three accounts, six transactions and zero personal operations are consistent with the seed. No live phone SQL, before image, marker history, timestamp or bundle attestation was available. Those totals cannot establish the origin of the v7 file or prove preservation of hidden records.

In C:/Projects/Finasta-M4-Android, acceptance/launch.cjs pins the project and source. src/core/database/index.ts and m4-identity.ts restrict file selection and verify the Expo path and PRAGMA database_list against the expected main database. src/m4.ts prepare requires the synthetic marker on populated files. It seeds an empty test file at v6, exposes explicit migration via src/m4-panel.tsx and can validate an existing v7 file directly. The application tracks schema_migrations, not PRAGMA user_version (zero in the replay). The M4 root layout and More stack differ from main. Database Test is disabled in this route. Shared financial implementation matched on inspection. Normal main startup targets finasta.db and requires v7. It was never launched.

Read-only retained desktop evidence in Finasta-M4-Evidence/finasta-m4-only-GomwYT has 14 transactions and eight operations. Its v6 and v7 records share 2026-12-16 18:34:40 UTC. This is a different history and cannot establish a phone migration. See rqhm7rw/audit-comparison.json.

## Independent desktop sequence

Evidence root C:/Projects/Finasta-M4-Evidence/rqhm7rw. guard.cjs restricts desktop test connections to isolated memory or approved disposable paths and checks SQLite identity. The separate replay uses fixture m4.synthetic.rqhm7rw and finasta-m4-rqhm7rw-test.db. Under run-nh6vu6, baseline.json, v6.json and formal-v6.json document the starting state. After close and reopen, explicit migration advanced the ledger from v6 at 2026-12-16 18:59:27 UTC to v7 at 18:59:28 UTC. v7.json preserves every pre-existing row including the first six migration markers. Seven new tables were empty. ready.json follows the financial cases in [Android acceptance](ANDROID_ACCEPTANCE_REPORT.md).

| Table | v6 | v7 before activity | Backup state |
|---|---:|---:|---:|
| account_transfers | 1 | 1 | 2 |
| accounts | 4 | 4 | 4 |
| app_settings | 1 | 1 | 1 |
| budget_allocations | 1 | 1 | 1 |
| budget_period_allocations | 1 | 1 | 1 |
| budget_periods | 1 | 1 | 1 |
| budget_rules | 0 | 0 | 0 |
| budgets | 1 | 1 | 1 |
| categories | 3 | 3 | 3 |
| change_logs | 0 | 0 | 0 |
| commitment_payment_allocations | 1 | 1 | 1 |
| commitment_payments | 1 | 1 | 1 |
| financial_commitments | 1 | 1 | 1 |
| financial_preferences | 1 | 1 | 1 |
| income_plans | 1 | 1 | 1 |
| income_targets | 0 | 0 | 0 |
| personal_agreements | - | 0 | 2 |
| personal_late_interest | - | 0 | 0 |
| personal_operations | - | 0 | 11 |
| personal_parties | - | 0 | 2 |
| personal_pending | - | 0 | 1 |
| personal_requests | - | 0 | 10 |
| personal_revisions | - | 0 | 2 |
| rule_execution_logs | 0 | 0 | 0 |
| savings_contributions | 1 | 1 | 1 |
| savings_goals | 1 | 1 | 1 |
| schema_migrations | 6 | 7 | 7 |
| transactions | 6 | 6 | 17 |

## Before and after

- cash ₹2,450, bank ₹13,975, card unknown and dedicated probe ₹10,000 were identical across migration. Combined available ₹26,425 includes the extra probe. No guessed card balance.
- All six original transaction rows remained identical including legacy Loan +₹300, Lent −₹100, Credit settlement +₹123, EMI −₹525, salary +₹5,000 and meal −₹250. No inferred personal classifications. The ₹500 bank-to-cash transfer was preserved.
- The ₹1,000 budget allocation, period snapshot and zero rollover were unchanged. Nonzero rollover is not demonstrated by this fixture. The ₹2,000 savings goal and ₹400 contribution and ₹5,000 income plan were preserved.
- Formal schedule and payment allocation matched. The ₹525 EMI retains ₹500 principal, ₹10 interest and ₹15 unapplied. A separate manual ₹12 split has ₹10 interest and ₹2 principal. Personal activity did not rewrite the schedule.

## Recovery

Original M4 rehearsal used a new desktop directory finasta-m4-only-QBvD3W under the evidence root. Its finasta-m4-android-test.db, finasta-m4-android-backup.db and finasta-m4-android-restore.db shared logical digest d36bef7b0c5182e0f0d1a71fbee5721cb74bdd26c448f2ee6cc5f081407f9186. No handset file was reused.

The separate run-nh6vu6 used Python SQLite backup with read-only source and distinct new destinations finasta-m4-rqhm7rw-backup.db and finasta-m4-rqhm7rw-restore.db. Identity checks, reopening, v7 reconciliation, integrity_check and foreign_key_check passed. All 28 tables matched including transactions, reversals, replacement, snapshots, formal records and one pending request. Logical SHA-256 for all three was 4d05b343283d6e5db5da26a30e6ca3d60589f16abd495f6c4c704a106c918d1a. This compares records, not physical file bytes.

At backup, probe ₹13,460, cash ₹2,950, owed ₹5,400 and receivable ₹1,500 reconciled with 17 transactions and 11 operations. A separate disposable copy in run-WZxHGJ resumed the pending ₹10 collection twice. One movement resulted, leaving probe ₹13,470, receivable ₹1,490 and 18 transactions. Reopen recovered the receipt. See draft.cjs and draft.log.

## Required physical evidence

When authorized for device work, use only C:/Projects/Finasta-M4-rqhm7rw. Run node acceptance/launch.cjs --check and only after successful identity verification run node acceptance/launch.cjs on port 8150. Stop if filename, fixture, v6 or four-account baseline differs. Capture the before state and all financial snapshots before pressing migrate. Compare v7 and reopened state, run diagnostics and test the modules with probe only. Never reset the earlier M4 file. Rehearse separate backups and restore through Expo SQLite on device. Expo Go sandbox file handling, WAL consistency on device, Android interruption, native restore and release storage ownership remain unproven. Real data use requires separate authorization and a verified recovery path.
