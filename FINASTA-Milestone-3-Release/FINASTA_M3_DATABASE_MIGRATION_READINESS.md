# Migration readiness

Synthetic desktop results only. The new release-readiness test builds v6 in memory with three accounts, historical credit activity, ambiguously named transactions, a transfer, preferences, a budget and rollover, savings, an income plan, a tracked EMI payment and allocation. It applies the personal migration and inserts prepared requests into v7 through real SQLite triggers for two agreements and one mixed payment.

- Snapshot every non-internal historical table except the migration journal. Throw immediately after writing the v8 journal marker. Verify v7 remains, no card objects survive and all captured rows compare equal.
- Retry initialization twice. Compare all old rows again, including personal operations and their links. Historical credit liability remains unknown. Only then confirm the opening, make a purchase, pay and refund. The statement closes at 7,500 paise.
- Ten overlapping write and balance-read pairs produce ten distinct IDs and a net debit of exactly 55 paise. The test checks the final balance, without assuming intermediate reads have any particular order.
- Export, encrypt, decrypt, preview, restore to another initialized fixture and compare all 30 supported table images. SQLite integrity returns ok and foreign_key_check has no violations on either database.

The first test drafts correctly encountered the closed-period guard and mandatory refund reference. The final fixture posts new expenses in an open month and links the original purchase. No guard was relaxed.

Fresh startup was exercised in a temporary Chrome profile. Existing cards-security, reliability and hardening tests cover unknown balances, no inferred card history, interruption, replacement and populated legacy data. An injected exception is distinct from Android process termination. No production preflight or activation has occurred.
