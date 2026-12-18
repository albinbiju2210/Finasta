# SQLite and recovery

Schema stays at v8 with 30 supported tables. No new DDL, migration, reseed, activation flag or fallback. Existing transactions.payment_method stores the selected method. app_settings stores entry.account. change_logs uses the existing entity index and rowid order. Backups preserve rowid. Each write including its journal entry shares one SQLite transaction. Currency amounts are integer paise.

- entry stores complete transaction snapshots and notes. The live transaction drives all posted account and reporting effects.
- saving stores signed deltas and a version chain against original contributions or a withdrawal. The original contributions and changes together are authoritative.
- receipt stores explicit links or unlink tombstones. terms stores prior plan terms and effective dates.
- emi-state, allocation and emi:<loan> retain payment context and corrections. Active payment rows and allocations drive balances.

src/core/database/integrity.ts adds history checks to v8 validation including receipt references and savings delta replay. Existing foreign keys and indexes remain. Journal links are application-validated, without new SQL foreign keys. Existing encrypted export and restore algorithms are unchanged. v7 restores still use v8 compatibility conversion. Do not downgrade a populated file to an older client. An older reader can miss the new logical records despite the same schema version. Keep a verified pre-change backup. Production data was never opened.
