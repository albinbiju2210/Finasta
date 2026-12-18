# Milestone 5.4 test record

All financial probes used new synthetic SQLite connections. The isolated desktop copy used the pre-existing DatabaseSync guard, a dedicated evidence root and TEMP/TMP redirected to that root for the file-based process recovery tests. No production app was started. The main checkout was used for type generation and lint, not for ledger initialization.

## Results

- Full guarded node --test --test-concurrency=1 tests/*.test.cjs run reported 239 passes with no failures, skips, cancellations or todo. The prior 230 cases were retained. The nine added cases are tests/safety54.test.cjs.
- Five audit reproductions H1–H5 plus civil calendar and history/restore passed in Asia/Kolkata (runtime alias Asia/Calcutta), America/New_York and UTC. Two additional cases verify partially edited records and contextual merchant/account reuse.
- Existing conversational cases cover all 23 action keys through module services, stale review, concurrent confirmations, write failure, cancellation, expiry, interruption, unresolved cards, revision history and closed periods. Examples include flat EMI ₹525 split into ₹500 principal, ₹10 interest, ₹15 unapplied. Explicit collection and repayment splits yield ₹5 income and ₹20 expense. The savings correction and withdrawal fixture retains ₹300 and no cash movement. A replacement then voided transfer leaves zero flow.
- Independent 5.4 query probe with ₹100 Food, ₹500 borrowed and ₹210 repaid including ₹30 interest showed the three gross Activity entries, no reported income and only ₹100 and ₹30 on the expense list. H1 and H2 assert actual principal, interest, liability and spending. H5 asserts INR 1,200.05 as 120005 paise.
- A different synthetic backup replaced the previous financial snapshot after chat deletion. Integrity and foreign key checks passed. The test also simulates failed chat deletion and confirms the replacement callback cannot proceed.
- npm run typecheck regenerated declarations using the installed Expo SDK. /assistant was present in the checkout. TypeScript, ESLint src --no-cache and Expo lint --no-cache all exited zero. No broad cast, ignored route error or compiler relaxation.

## Issues caught during implementation

Early confirmation filtering blocked legitimate action titles containing “correct” or “change”. Exact registered confirmation text now has priority. An early split prompt changed existing collection ordering. The extra early prompt now applies specifically to mixed payments. Testing an edit after a note change also identified the need to ask for a new amount instead of reusing the old one.

The Android acceptance report distinguishes actual device work from desktop evidence. APK and AAB files, signing material, device captures, financial fixtures and logs are excluded from Git.
