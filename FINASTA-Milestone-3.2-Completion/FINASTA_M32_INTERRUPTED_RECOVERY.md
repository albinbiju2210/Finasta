# Controlled interruption results

All new cases in tests/recovery-stages.test.cjs passed on Windows with Node SQLite and independently reopened files. No interruption was attempted on production or on a phone. A preload guard confined persistent opens to named synthetic files below the temporary evidence root and checked PRAGMA database_list.

| Worker exit point | Result on reopen |
| --- | --- |
| Before password derivation, after derivation, after authenticated decryption | Old ledger intact |
| Validation entry, scratch database preparation | Old ledger intact |
| Destination before deferred keys and trigger removal | Old ledger intact |
| Immediately after a destination INSERT INTO "transactions" batch returns | Old ledger intact |
| After trigger recreation before verification and after verification before commit | Old ledger intact |
| After restore promise returns and commit completes | Complete replacement |
| Immediately after inserting migration marker 8 inside the transaction | v7 schema and marker preserved, v8 retry passed |

Each restore case checks all table images after a fresh open, SQLite integrity and foreign keys. A repeat restore after success produces exactly the same rows, including the personal posting. Migration compares the sqlite_master catalogue before retry. Existing reliability tests additionally exercise exceptions and process exit after account insertion.

The worker deliberately exits at known boundaries. It does not interrupt an instruction inside SQLite, the middle of a native scrypt round, or an Android file provider. Validation databases are in memory. No plaintext export temp file is created. The Android file adapter tests simulate write failure, mismatched readback and failed cleanup. Process death during a provider write can still leave an incomplete encrypted document. Never use a file that has not passed readback and authenticated preview.
