# Conversation encryption

Previously the native document or web localStorage value was plaintext. New retained history uses the existing FINASTA seal and unseal functions. They use scrypt (N 32768, r 8, p 3), 16-byte random salt and XChaCha20-Poly1305 with a 24-byte nonce, authenticated header and platform randomness. Backup keys and passwords are never imported. The protected payload starts with FINASTA chat v1 and a newline. A decrypted financial backup, unsupported format, wrong password, damaged ciphertext or legacy unencrypted input cannot unlock as an encrypted chat.

The user supplies a 12–256 character password. It is kept in a screen-local reference while unlocked. Leaving the screen unmounted discards that reference. There is no permanent password storage or recovery key. Forgetting it means erasing inaccessible chats. The underlying crypto service clears derived byte arrays. JavaScript strings cannot be reliably zeroed. App backgrounding alone does not guarantee immediate unmount or relock.

Each retained update derives a fresh key and writes authenticated ciphertext. This can add latency and memory pressure. The response is displayed before persistence for new turns. Controls are busy during the write. No silent plaintext fallback. The store does not provide crash-atomic file replacement, so a process kill can lose the newest conversation or require erasure of damaged chat storage. A previous application version does not support opening these encrypted chats. Financial backups remain independent.

Automated tests exercise random test credentials, known plaintext upgrade, mismatch, wrong password, corruption, header incompatibility, invalid content, disabled storage, interrupted replacement, deletion and restart decoding.

## Physical findings

The initial isolated copy excluded the local modules junction. It used the JavaScript scrypt fallback and remained busy more than a minute after setup began. That synthetic process was stopped. The acceptance shell now links the same native module sources as the checkout. Gradle compiled finasta-kdf. Both release artifacts were checked for the FinastaKdf native marker.

After rebuilding with native derivation, the first attempt reported a storage failure yet the vault could be unlocked after restart. Expo SDK 58 File.write returns a promise. The adapter did not await it before read-back. Native storage now uses writeSync for the bounded ciphertext followed by synchronous read-back. This also prevents an outstanding write from completing after deletion. tests/protection55.test.cjs simulates the SDK's deferred write and checks immediate verification and deletion. File I/O can occupy the JS thread. It runs for opted-in changes, never on keystrokes. Avoid assuming Expo Go has the native module.
