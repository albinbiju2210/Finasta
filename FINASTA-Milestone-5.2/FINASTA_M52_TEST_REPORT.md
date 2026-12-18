# Milestone 5.2 verification

Only isolated synthetic inputs were used. The seven implementation and test files were compared with the tested copy. No migration or production database access was required.

## Desktop

- node --test --test-concurrency=1 tests/*.test.cjs under the M6 synthetic guard passed 224 of 224 in 77.10 seconds. Zero failed, skipped, cancelled or todo. 204 existing tests and 20 new cases in tests/conversational.test.cjs.
- TypeScript --noEmit, ESLint on src and Expo lint --no-cache passed.
- Command cases include rupee amounts, spelling, dates, ambiguous accounts, corrections, invalid values, cancellation, expiry, restart, stale choices, concurrent and repeated confirmation. A query-only write failure left no pending ticket.
- Isolated SQLite paths cover income, expense, correction, search, reversal journal, transfer replacement and void, budget allocation and closed periods, savings adjustments, personal principal and interest, EMI split (₹525 into ₹500 principal, ₹10 interest and ₹15 excess), card purchase, refund, settlement and statement reversal. v8 backup and restore comparison passed with integrity_check ok and zero foreign_key_check rows.

## Android

Offline Android export and Gradle assembleRelease and bundleRelease passed. APK and AAB signatures verified with the acceptance certificate. Checked embedded bundle identity and absence of production filename, Database Test route, packaged database and private key files. Test build has no INTERNET permission. SHA256SUMS.txt identifies local artifacts.

Motorola edge 70, Android 17, USB. Installed the hash-checked ARM64 APK in local.finasta.f52 with finasta-f52-test.db. Restored an encrypted synthetic v8 fixture and cold started with three accounts, three transactions and zero transfers.

| State | Available | Income | Expenses | Net | Card C |
|---|---:|---:|---:|---:|---|
| Baseline | ₹1,465 | ₹2,000 | ₹20 | ₹1,980 | Unknown |
| Confirmed once | ₹1,115 | ₹2,000 | ₹370 | ₹1,630 | Unknown |
| Reversed and cold restarted | ₹1,465 | ₹2,000 | ₹20 | ₹1,980 | Unknown |

“Spent 300 on food” prompted for an account. Selected A, reviewed ₹300, corrected to ₹350 before confirmation. Repeating Confirm found no complete proposal. Activity showed four transactions. “Reverse food expense” gave two choices. Selected the ₹350 record. Generic confirmation was insufficient. Confirm reverse transaction succeeded. The journal retained both events and the original ₹10 snack. The shared service labels this reversal “Reversed from Activity” even when initiated in chat.

Local screenshots in screens/ follow baseline, welcome, choices, before, review, saved, duplicate, posted, activity, select, destructive, reversed, restored and journal. Screenshots and build binaries are excluded from Git. Other financial workflows were checked on desktop only in this round.
