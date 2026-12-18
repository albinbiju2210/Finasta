# Motorola encrypted recovery

Encrypted v8 synthetic inputs restored in M32. Each phone re-export was decrypted on desktop, validated with the application SQLite scratch path and compared by table, column and row with its source. All 30 tables identical in all three pairs. Empty export separately verified as zero accounts and transactions. No duplicate postings. Independent of the phone UI, using the same application validation code.

| Transactions | File selected to verified preview | Confirm through observed success |
| ---: | ---: | ---: |
| 118 | 1.180 s | ≤4.429 s |
| 2,018 | 1.699 s | ≤4.913 s |
| 20,018 | 6.431 s | ≤11.386 s |

Confirmation includes ADB polling. Large post-restore sample PSS 282,107 KiB and RSS 377,832 KiB. Wrong password, tampered ciphertext, truncated input and unsupported format all rejected before replacement. Legacy unencrypted v7 preview and restore passed. Re-export had the same 3 accounts and 4 transactions. Only the empty card_events table and migration 8 marker were added. See screens/legacy*.png.

## Forced termination

Last displayed stages before am force-stop are evidence of the UI phase only. A screenshot and dispatch take time. Both scratch and live transactions use the same replacement labels in src/core/recovery.ts.

- Key derivation during import. Cold restart 1,103 ms. Re-export matched the 20,018-transaction original across all 30 tables after negative tests and interruption.
- Replacement displayed, stop requested around 6.36 s after confirmation. Cold restart 826 ms. Retained the previous 4 transactions, −₹526.01 available and ₹21.01 expense. Two tables changed. Home calls advanceBudgetPeriodsThrough in financial-analytics.ts. The old recurring fixture went from 2 to 84 budget periods and matching allocations. All 28 other tables identical. In-memory replay returned integrity ok and no foreign-key violations before and after.
- Replacement displayed again around 8.97 s on the now current fixture. Cold restart 837 ms. All 30 tables matched the immediately preceding export exactly.

No partial import or automatic repeat observed. No claim of a specific SQL statement or commit boundary. Private cache cleanup after process death cannot be certified from a non-debuggable package. Scratch SQLite is in memory. Provider files and test exports were retained intentionally.

Three further preview interruptions targeted decryption, validation and final scratch verification. Last visible labels were key derivation, decryption complete and replacement respectively (screens/decrypt, validation, verify). Each cold start showed −₹526.01 and unknown credit. One combined re-export after the three matched the prior 30 tables exactly and replayed with integrity ok and zero FK errors. No separate export between those three stops.

Desktop tests/recovery-stages.test.cjs exercised ten child-process exits from key derivation to destination commit, checking integrity, foreign keys, full previous or committed image and safe retry. Native execution can advance between frames. Exact decryption, validation, preparation and post-restore boundaries require deterministic instrumentation before full device sign-off.

Two narrower preview attempts captured decryption complete and **post-restore verification** (screens/preparation.png and screens/postcheck.png). Both restarts showed the previous balance. This verifies the visible verification phase on the scratch preview, not an interruption inside destination verification.

An independent desktop replay advanced the original legacy export by 82 periods to 2026-12-18. The recovered image required zero advances. All 84 joined periods and allocations matched by dates, status, budget and allocation references, snapshot labels and categories, limits and rollover. December carry was 8,297,899 paise. Generated period IDs and creation times were excluded from this comparison.

Final export after those two stops matched the preceding stable baseline across all 30 tables. Desktop SQLite replay passed integrity and foreign-key checks.
