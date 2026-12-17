# FINASTA · Milestone 3 baseline

17 December 2026. Git was checked first. main tracked origin/main at baadd0e0536bc90a09d281aceb51b39f7b78ee2a. No staged, modified or untracked files. GitHub origin (albinbiju2210/Finasta) returned the same branch hash. Earlier commits 840d361 and 40f636c. Milestone 2 was already published. No duplicate commit or separation of unrelated edits was necessary.

## Release review

- Expo ~58.1.3, SQLite ~58.0.19, Expo Router, app version 1.0.0 and Android code 2. No production package ID, native Android directory, EAS configuration or configured release key. The generated release template selects the Android debug certificate. The launcher uses template artwork. No store identity can be inferred. Use a separate synthetic build and keep distribution blocked.
- Prior test manifest allowed OS backup and requested legacy storage, overlay and vibration permissions. Restrict release manifests. The database-test route is protected by __DEV__ but its source must also be excluded from the isolated candidate.
- src/core/database/index.ts opens a single named database. It coalesces startup, enforces foreign keys and migrates through v8 on initialization. The v8 trigger links only new purchases. src/core/database/cards.ts replays liability events independently. Ordinary credit income stays excluded. Account balance, loan schedules, EMI allocations, personal ledger, signed budget adjustments and analytics have separate responsibilities. No formula redesign planned.
- src/core/recovery.ts uses bound data, independent in-memory validation and an owned transaction. src/core/backup-security.ts uses authenticated XChaCha20-Poly1305, fixed scrypt parameters and Expo random bytes. Legacy v7 import is plaintext. Settings clears secrets on completion and blur. Earlier physical v7 evidence cannot establish v8 behavior.
- src/app/_layout.tsx mounts SQLiteProvider above navigation. src/core/database/ownership.ts queues writes on a provider. Separate browser documents can compete for the Expo SQLite worker's origin-private file pool. Investigate before release.
- ADB listed no devices. Owner selected desktop only. No production startup, data inspection, signing key creation or distribution authorized.
