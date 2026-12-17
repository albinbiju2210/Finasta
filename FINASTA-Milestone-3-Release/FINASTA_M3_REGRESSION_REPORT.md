# Regression record

Windows desktop with isolated SQLite fixtures and a temporary browser profile. No user ledger access. The tested copy matched all 172 compared files under src, scripts, tests, assets and top-level package and Expo configuration in the destination.

| Check | Result |
| --- | --- |
| node --test --test-concurrency=1 | 182 executed, 182 passed, 0 failed, 0 skipped, 0 canceled, 0 todo. 81.664 s |
| TypeScript tsc --noEmit | Exit 0 |
| ESLint src tests app.config.js | Exit 0 after adding the explicit Node Buffer import to the new test |
| Expo lint | Exit 0 |
| Expo dependency check | Offline cache reported up to date with a reliability warning. No live registry validation |
| Expo web and Android exports | Both exit 0 |
| Fresh Chrome profile | Legacy restore, cards, encrypted round trip, navigation and lock handoff passed |
| Large variant | Separate run with 20,000 additional transactions. Not added to the suite total |
| Native packaging | See release build report |
| Physical acceptance | Outside desktop scope. No corresponding test counted as passed or skipped |

The suite includes real Node SQLite and service tests alongside model tests. Coverage includes cash and transfers, credit liabilities and corrections, loan principal and interest under flat and reducing schedules, EMI allocations, personal-debt principal and interest, closed budget guards, spending, savings, plans, activity and analytics, migration rejection, foreign keys, encrypted replacement and desktop process interruption. Native Expo transaction behavior is not reproduced by the Node adapter.

The two additions in tests/release-readiness.test.cjs cover the document lease with a fake lock manager and mixed-history upgrade and recovery with real SQLite. Chrome separately exercised real Web Locks. Existing tests and financial logic were unchanged. Additional checks confirmed separate browser exports used different salts and nonces. Unsupported header version and truncated input were rejected. The offline profile rejected a missing Android package and excluded network access with a package set.
