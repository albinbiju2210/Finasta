# Identity and deployment boundary

Current source version 1.0.0, Android code 2, scheme finasta, light appearance. No existing production package was declared. No package was invented for distribution. Provide FINASTA_PRODUCTION_PACKAGE only after the owner confirms the real installed application ID and signer. The explicit production profile uses FINASTA, requires FINASTA_OFFLINE_RELEASE=1 and rejects conflicting identities or local test IDs. Keep these environment inputs out of the acceptance workspace.

The isolated candidate uses local.finasta.f32a, FINASTA M32 TEST, scheme finastaf32a and finasta-f32a-test.db. The acceptance copy removes the developer route and enables extra.backupTimings for stage reporting. No production key or live file is used. Keep test identity distinct from all earlier packages. Do not install over earlier rehearsals.

Android automatic backup remains disabled. The offline profile excludes network access, overlay, old storage permissions and vibration. The original template launcher, adaptive and splash artwork still require approved branding. Verify package continuity and monotonically increasing code against actual distribution history before selecting a release version.

## Production migration hold

Follow [the detailed existing runbook](../FINASTA-Milestone-3-Release/FINASTA_M3_PRODUCTION_MIGRATION_RUNBOOK.md). Do not launch the v8 initializer against production for discovery. First confirm identity and version using authorized original-version tooling. Freeze writers, retain consistent encrypted copies including WAL state, demonstrate original-version restoration and reconcile all rows and financial amounts on a separate copy. Require written owner approval before installing or starting the exact production build. Validate schema chain, foreign keys, integrity, balances, closed snapshots and all 30 table images after migration. On any mismatch freeze writes and preserve both states. Never edit migration markers, downgrade in place or silently replay entries. No activation authorized.
