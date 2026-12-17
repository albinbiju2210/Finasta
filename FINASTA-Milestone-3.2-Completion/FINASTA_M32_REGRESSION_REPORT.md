# Desktop regression results

Windows Node 22.14 with SQLite identity guard and separate synthetic profile. Final node --test --test-concurrency=1 executed 185 tests in 51.27 s. 185 passed, 0 failed, 0 skipped, 0 canceled and 0 todo. Physical tests excluded from this total by the desktop-only instruction.

TypeScript --noEmit, ESLint on src, tests and app.config.js, Expo lint and web and Android exports passed. Offline compatibility check reported current dependencies with an offline reliability warning. APK and AAB release builds passed. Tested production profile guard with a placeholder config only. Conflicting test package and non-offline production configuration rejected.

First suite run had one failure. The Android provider mock lacked delete and masked its simulated full-disk error during cleanup. Added the operation and verified deletion counts plus failed cleanup without removing original assertions. Fixed two Node test lint errors by resolving package.json instead of using an implicit directory global. Earlier Gradle warm-up lacked a signing path. Actual release build supplied isolated test credentials. A sandbox JVM launch stalled. The successful separate desktop JVM comparison was run with three synthetic vectors.

Real SQLite tests cover migration rollback/retry, posted components and balances, transfer exclusion, loans, EMI allocations, personal debts, card settlements, statements and refunds, closed budgets, savings, encrypted and legacy restore, interruption and integrity. New process-exit coverage is detailed separately. Desktop Node SQLite cannot establish Android OS recovery.

Headless Chrome 159 ran under a new profile, loopback server and synthetic database literal. Restored an encrypted backup and independently verified a new download against all 30 input table images and image digest. Six full navigations and queued second-tab handoff passed with ₹75 retained. Nine web captures saved. No existing browser storage used.
