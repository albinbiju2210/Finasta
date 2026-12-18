# Verification

Main and remote main matched d5584332606b1d4e1e235cc0e8b96116ec9c590e at start. Working tree clean. Desktop tests ran outside the checkout with an inherited DatabaseSync filename and path guard. First baseline attempt refused six file-backed cases because TEMP was outside the evidence root. Redirecting TEMP and TMP there retained the guard and passed all 224 baseline cases.

Final node --test --test-concurrency=1 tests/*.test.cjs passed 230/230 in 191.40 seconds, zero skipped, failed or cancelled. The six new advanced-ai cases also passed independently. TypeScript --noEmit, ESLint src and Expo lint --no-cache exited zero. No production profile launched. No accounting service, schema, dependency or migration edits.

- tests/advanced-ai.test.cjs covers the sample variants, grouped INR, merchant, last Monday, ambiguity, contextual range change, exact record edit preview, reset, duplicate warning, transcript restriction, expiry, malformed history, empty results, pace boundaries, recurring expenses and 10,000 rows.
- tests/conversational.test.cjs exercises service paths for the 23 actions including corrections, protected periods, failed writes, re-entry, repayments, EMI allocations, refund and settlement. The assistant restore case checks totals, integrity_check ok and empty foreign_key_check. tests/intelligence.test.cjs covers read-only reports, unknown values and backup equality.
- Source hashes of all 12 changed app files matched the isolated F53 project. Gradle offline assembleRelease and bundleRelease succeeded using ARM64 and the existing disposable acceptance signer. Gradle reported deprecations for Gradle 10. APK signature and AAB jar signature verified. APK badging showed neither INTERNET nor RECORD_AUDIO. Both JS bundles contained finasta-f53-test.db and the updated assistant features. Both excluded finasta.db and finasta-f52-test.db. No database or keystore entries in either archive.

APK SHA-256 D6EEA9FB45E2D211341FD16D5677882615691D7E22CBCB9F954474DEF25DF943

AAB SHA-256 3035607CBCA21CE5D9962E579D064A2FBE8AA80589EFB776A35CFA86F9468C90

## Physical acceptance
Motorola edge 70, Android 17 via USB. Fresh package local.finasta.f53. Installed APK SHA-256 matched. Home opened at zero, Settings displayed SQLite v8. The encrypted Core4Test.json hash matched the isolated synthetic desktop fixture. Restore preview showed M4Test v8, three accounts, three transactions and zero transfers. Restore succeeded. Cold restart baseline available ₹1,465, income ₹2,000, expenses ₹20, net ₹1,980 and credit C unknown.

Opted into device history. Food month to date returned ₹20. Follow-up last month showed November 1–30, ₹0. The transaction drill-down retained Food and November with no matches. Borrowing ₹500 for Maya into A saved once. Repeating Confirm found no proposal. Repayment ₹210 showed ₹200 principal and ₹10 interest and saved. Transferred ₹50 from A to B. Generic Confirm could not reverse it. Confirm reverse transfer reversed the selected movement.

Saved a ₹42 Food purchase on credit card C and selected that exact event for a confirmed reversal. Prepared a ₹100 expense without confirming it, force stopped only the test package, and restarted. The saved chat displayed “Past preview · inactive”. Confirm reported no complete proposal. Home reconciled after restart.

| Metric | Baseline | Final | Explanation |
|---|---:|---:|---|
| Available | ₹1,465 | ₹1,755 | +₹500 borrowing −₹210 repayment |
| Income | ₹2,000 | ₹2,000 | No principal counted |
| Expenses | ₹20 | ₹30 | ₹10 interest only |
| Net | ₹1,980 | ₹1,970 | Income less reported spending |
| Owed | ₹0 | ₹300 | ₹500 less ₹200 principal |
| Card C | Unknown | Unknown | No opening balance inferred |

UI checks used Android accessibility nodes for controls and inputs, on-screen keyboard, scrolling, screenshots and native restarts. No TalkBack, enlarged font, web or iOS acceptance. EMI, card settlement and refund, closed budgets, savings adjustments and remaining action combinations were automated desktop tests only in this round. No production data accessed.
