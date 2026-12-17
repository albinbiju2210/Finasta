# FINASTA production migration rehearsal · 17 December 2026

**BLOCKED** for real-data migration. The owner confirmed there are no real financial records in any environment. This is an absent source, not a failed integrity check. A fresh installation or an empty database cannot demonstrate preservation of historical finances.

## Source and safety

The owner identified Windows browser use. The configured filename is finasta.db. No authoritative browser profile, origin, physical file set or v6 history was established. The installed expo-sqlite web worker uses an origin-private access-handle pool with a virtual file header. Absence of a plain filename in the project tree proves nothing about the browser ledger. No browser storage files were read. No SQL, file copies, writes, journal operations, application startup or Database Test against the original. No original file was selected, so metadata, WAL, SHM, rollback journal, schema version, application ID and source hash are unknown. Preservation is by non-access, without a before/after hash claim.

src/app/_layout.tsx binds SQLiteProvider to initializeDatabase in src/core/database/index.ts. Its initialize function calls sourceVersion against schema_migrations, can initialize prior schemas, then calls applyPersonalMigration in src/core/database/personal.ts when below v7. That code requires an owned transaction, checks legacy v6, installs schema and guards and records version 7. The outer transaction in src/core/database/ownership.ts includes diagnosis and backing verification. Normal startup is unsuitable for read-only inspection.

## Rehearsal coverage

| Gate | Outcome |
|---|---|
| Consistent protected backup, inventory and hashes | No source selected. No backup created. |
| Candidate v6 → v7 and reopen | No candidate created. Neither migration nor activation executed. |
| Integrity, foreign keys, object inventory and row counts | Unmeasured on real data |
| Accounts, transactions, transfers and card settlements | No real baseline for identifiers, classifications, balances, null credit or movement comparison |
| Budgets, historical snapshots, rollover, savings and income plans | No real baseline. No Income Receipts migration |
| Loans, installments, payments, interest, principal and allocations | No real history compared or recalculated |
| Personal ledger and integer paise invariants | No real candidate. No historical classifications inferred |
| Restore, interrupted commit, duplicate prevention and retry | No real backup or disposable copies. Prior synthetic evidence remains separate |

## Standalone Android

The standalone synthetic checks passed on the Motorola Edge 70, Android 17, without Expo Go or a development server. The existing M6 synthetic package local.finasta.m6757a012d was unused on the device. All 98 source files in C:/Projects/Finasta-APK-7b46ca matched the verified synthetic project. Local Gradle assembleRelease built an arm64 APK using the template test key, separate SDK and shortened CMake staging paths. No production identity or release configuration changed. APK signature v2 verified. APK SHA-256 048CC7B1B9439D9C9EE413E190BF372733378F84815607E27AA00CF50753E2AE. The APK is for testing only.

The embedded bundle and code scan found only finasta-m6-757a012d-test.db and the matching -backup.db and -restore.db names. Native SQLite verified /data/data/local.finasta.m6757a012d/files/SQLite/finasta-m6-757a012d-test.db. This package has separate storage from the identically named Expo Go fixture. The test app remains installed on its v7 panel.

- First cold launch verified v6, four accounts, six transactions and zero personal operations. Explicit v7 migration reported all original rows preserved.
- ₹12.34 was visible above the Transfers keyboard and dismissed without posting. Total transfers stayed ₹500.
- Flat and reducing schedule startup checks passed. The flat EMI had ₹510 due less ₹12 allocated. Paid ₹498 principal once, zero new interest, two installments covered, zero principal remaining and no next date. Test account ₹10,000 → ₹9,502. Seven transactions. Credit stayed unknown.
- Backup restored into a separate synthetic file, reopened and reconciled. The verification includes integrity, foreign-key, row and balance checks. Force-stop and cold launch changed process 21840 → 24527 with identical final figures.
- [Screenshots](file:///C:/Users/User/OneDrive/Documents/ChatGPT/albinbiju/M7-7b46ca/) include standalone_v6.png, initial.png, standalone_keyboard.png, synthetic_EMI.png, backup_restore.png and cold_restart.png. No fresh empty production install or real migration tested.

## Risks and decision

- Blocking for a real migration claim — no real v6 dataset. If the intended launch starts empty, treat it as a fresh-install decision. Do not create artificial production history or delete test storage to simulate migration.
- Medium — standalone cards rendered visibly darker than Expo Go, with lower contrast for secondary text. Review before release. The test key is unsuitable for distribution.
- High — ordinary startup can migrate existing data. Keep activation, release and any future real-data access under separate approval.
- Low — Mission 6 recorded a transient Expo Go warm-start error and test-file lint findings. TypeScript and offline Expo lint passed during this review.

## Preservation record

Branch main, HEAD 40f636c8583f0d6388e6f561e32e2bc4107524c6. The following 22 modified and five untracked paths were present at intake. Final status retains these entries, with the existing readiness report updated and this new untracked report added. No staging or commit.

```
 M FINASTA_ARCHITECTURE.md
 M README.md
 M package-lock.json
 M package.json
 M src/app/(tabs)/(more)/commitments.tsx
 M src/app/_layout.tsx
 M src/app/commitments/[id].tsx
 M src/app/commitments/[id]/payment.tsx
 M src/app/transfers.tsx
 M src/components/commitment-model.ts
 M src/components/transaction-model.ts
 M src/core/commitment-payment-allocations.ts
 M src/core/commitment-payments.ts
 M src/core/database/personal.ts
 M src/core/loan-calculation-utils.ts
 M src/core/loan-calculations.ts
 M src/core/loan-schedule.ts
 M src/core/transaction-service.ts
 M tests/commitment-payment-allocations.test.cjs
 M tests/commitments-dashboard.test.cjs
 M tests/loan-schedule.test.cjs
 M tests/transaction-service.test.cjs
?? FINAL_ANDROID_ACCEPTANCE_REPORT.md
?? PRODUCTION_MIGRATION_READINESS.md
?? src/components/keyboard-visibility.ts
?? src/core/emi-dates.ts
?? tests/transfer-keyboard.test.cjs
```

