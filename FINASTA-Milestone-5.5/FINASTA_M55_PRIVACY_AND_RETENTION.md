# Retention and deletion

History starts off. Financial conversations work without a password. In Chats, choosing Keep encrypted history with a new password starts with an empty conversation. Temporary exchanges are excluded. An existing encrypted file stays locked until explicit unlock, which replaces temporary conversations. Older plaintext history requires an explicit choice to protect or erase it. No plaintext rewrite occurs automatically.

The history snapshot stores at most five threads of ten display turns. Inactive previews have no executable state. Erasure clears the store, verifies absence and resets the active engine and draft. Re-enabling starts empty. Single-chat deletion waits for the encrypted replacement to be written and read back. A failed save stops further retention and warns that old copies may remain. Confirmed financial actions are independent of chat persistence.

The restore screen clears retained chats before ledger replacement. Clear failure prevents replacement. Interrupting a restore can leave chats erased. A late encrypted writer checks the current stored value and screen lifetime before writing. This detects sequential stale writes. Browser storage is not transactional across tabs.

Raw errors were removed from regular screen logs. Development diagnostics no longer print result objects, SQLite exceptions, loan or payment payloads. Chat inputs disable autofill and spelling assistance where supported. The diagnostic route was not run. These changes cannot guarantee protection against compromised devices, keyboards, screenshots, crash tooling, OS copies or physical recovery of deleted blocks.

Regression coverage includes tests/render55.test.cjs, tests/protection55.test.cjs and tests/safety54.test.cjs. See ANDROID_ACCEPTANCE for the physical restart and deletion sequence.
