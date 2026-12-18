# History and restoration

The previous opt-out removed a saved file while keeping the reducer populated. Enabling retention could persist the same messages again. The history adapter now calls eraseHistory to remove storage and verify absence. Changing retention clears the active thread list, drafts, suggestions and working context. Re-enabling starts with a blank chat. Deleting a single thread keeps other threads. The last deletion returns an empty session.

Retention is optional. It stores up to five threads of ten display turns. Restart reads validated snapshots only. The executable proposal identifier, prepared operation and approval are never restored. Old previews become inactive. The chat UI warns that changing retention clears open chats.

## Backup boundary

The existing app uses password-based scrypt derivation and XChaCha20-Poly1305 for encrypted backups (src/core/backup-security.ts). The chat store is separate, with no reusable password or retained encryption key. No new encryption, permissions, backup schema or key storage was introduced. Existing local history has no extra application encryption. Avoid retention on shared devices.

On approved backup replacement, RecoveryPanel calls withClearedHistory before the original restore service. It refuses to proceed if retained chats cannot be cleared. This ordering avoids displaying old financial answers if the app stops immediately after ledger replacement. The confirmation warns that a restore failure can still leave chat history erased. A successful restore remounts the navigation stack. Preview and cancellation do not trigger deletion.

## Verification and limits

The safety54 test used an in-memory store to check erase, restart serialization, re-enable, deletion, failed erasure and a real synthetic SQLite backup replacement. The replacement changed the report from ₹30 spending to zero and left integrity_check ok and no foreign-key violations. See ANDROID_ACCEPTANCE for native coverage. Web localStorage, concurrent tabs, operating-system copies, secure physical deletion and crash-atomic document writes are not certified. Turning retention off is a logical deletion within this installation.
