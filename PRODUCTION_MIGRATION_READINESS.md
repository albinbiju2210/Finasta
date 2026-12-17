# Production migration readiness · 17 December 2026

## Mission 7 update · 17 December 2026

**BLOCKED** for real-data migration. The owner confirmed there are no real records. Source identity and version are unverified. No protected backup, candidate, comparison or activation occurred. The prior synthetic results below apply only to the test environment. See [the rehearsal report](PRODUCTION_MIGRATION_REHEARSAL_REPORT.md).

The standalone synthetic checks passed on the Motorola Edge 70, Android 17, without Expo Go or a development server. The existing M6 synthetic package local.finasta.m6757a012d was unused on the device. All 98 source files in C:/Projects/Finasta-APK-7b46ca matched the verified synthetic project. Local Gradle assembleRelease built an arm64 APK using the template test key, separate SDK and shortened CMake staging paths. No production identity or release configuration changed. APK signature v2 verified. APK SHA-256 048CC7B1B9439D9C9EE413E190BF372733378F84815607E27AA00CF50753E2AE. The APK is for testing only.

The embedded bundle and code scan found only finasta-m6-757a012d-test.db and the matching -backup.db and -restore.db names. Native SQLite verified /data/data/local.finasta.m6757a012d/files/SQLite/finasta-m6-757a012d-test.db. This package has separate storage from the identically named Expo Go fixture. The test app remains installed on its v7 panel.

- First cold launch verified v6, four accounts, six transactions and zero personal operations. Explicit v7 migration reported all original rows preserved.
- ₹12.34 was visible above the Transfers keyboard and dismissed without posting. Total transfers stayed ₹500.
- Flat and reducing schedule startup checks passed. The flat EMI had ₹510 due less ₹12 allocated. Paid ₹498 principal once, zero new interest, two installments covered, zero principal remaining and no next date. Test account ₹10,000 → ₹9,502. Seven transactions. Credit stayed unknown.
- Backup restored into a separate synthetic file, reopened and reconciled. The verification includes integrity, foreign-key, row and balance checks. Force-stop and cold launch changed process 21840 → 24527 with identical final figures.
- [Screenshots](file:///C:/Users/User/OneDrive/Documents/ChatGPT/albinbiju/M7-7b46ca/) include standalone_v6.png, initial.png, standalone_keyboard.png, synthetic_EMI.png, backup_restore.png and cold_restart.png. No fresh empty production install or real migration tested.

If the first deployment starts empty, validate first launch in a new isolated app sandbox, confirm schema v7, zero unexpected movements, persistence and backup recovery. Do not clear existing browser or device storage. A fresh install needs a separate release decision. If real data is subsequently identified, freeze writers and capture a consistent read-only copy of the entire source set including sidecars before any SQL. Run the gates below only on verified copies. The normal startup path is unsafe for inspection.

## Previous synthetic decision


**CONDITIONALLY ACCEPTED for synthetic Android verification only.** Production activation remains on hold. See FINAL_ANDROID_ACCEPTANCE_REPORT.md and PRODUCTION_MIGRATION_RUNBOOK.md. No real file was opened, copied, migrated or inspected. Its identity, version, health and backup availability remain unverified. Do not launch normal FINASTA to discover its version. The existing startup path can perform upgrades automatically.

## Evidence and remaining risk

The isolated Motorola rehearsal passed explicit v6 → v7, native restore to a different filename, offline entries, restart and principal reconciliation. Desktop interruption, retry, reversals, snapshot history and migration checks passed on synthetic data. One warm Expo Go session could not load ExpoSQLite. Cold starts worked. Recheck native initialization in a release-like build before deployment, including standalone offline launch. Expanded test lint has one error and two warnings. One phone and synthetic history cannot establish compatibility with an unknown real ledger. Preserve the current clamped calendar rule unless another schedule policy is explicitly approved.

## Required gates

1. Obtain separate authorization for a private real-data backup and copy-only rehearsal. Agree on storage, retention, access and a maintenance window. Keep real records out of development logs, synced evidence folders and Git.
2. Freeze writers and prevent normal app startup. Verify the source directory, filename, SQLite main identity and actual version with a non-migrating tool. Stop on any discrepancy. Use a consistent SQLite backup including committed WAL state. Never copy a live main file alone. Keep an immutable protected original snapshot and independent rollback copy. Record checksums and timestamp.
3. Restore to a distinct disposable path and prove it opens independently. Check identity, integrity_check, foreign_key_check, version, catalog, row-level digest by stable key, relationships and financial totals against the frozen source. Require a clean verified v6 baseline before using the v6 procedure.
4. Create a separate candidate from the verified backup in an isolated directory with explicit filename allowlisting and no production fallback. Verify path and baseline again. Run the reviewed transactional migration once on the candidate. Reopen cold, verify v7 tables, indexes and triggers, diagnostics, foreign keys and all legacy row comparisons. A second open must make no additional postings.
5. Compare every account in paise including unknown credit, transaction IDs and classifications, both transfer legs, card settlements, period reports, income plans, budget snapshots and rollover, savings contributions, EMI schedules, due dates, principal, interest, unapplied payments and corrections. No inferred personal history or unexplained difference is acceptable. Stop and preserve discrepancies. Verify candidate backup and restore independently.
6. Present results, build identity, recovery evidence and cutover plan for explicit production approval. A copy rehearsal does not authorize replacement, release, activation or migration of the source. Revalidate a fresh frozen baseline if any data changed.

## Rollback boundary

Before cutover discard no evidence and keep the original untouched. A failed candidate can be isolated and recreated from the verified snapshot. Never downgrade by editing the schema version. Before accepting new writes require an approved recovery path with a compatible app, verified backup and matching SQLite sidecars. After new writes, restoring old v6 loses later activity. Freeze writes, preserve both states, reconcile the delta and obtain separate recovery approval. Never automatically overwrite a live ledger.
