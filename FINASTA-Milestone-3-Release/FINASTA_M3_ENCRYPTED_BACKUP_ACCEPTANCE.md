# Encrypted backup acceptance

Desktop pass. Android pending.

src/core/backup-security.ts produces format 2 with scrypt N=32768, r=8, p=3 and a 32-byte key. Each export requests 16 salt bytes and 24 nonce bytes. XChaCha20-Poly1305 authenticates the header as associated data. Password confirmation is mandatory on export. Legacy format 1 schema 7 intake is explicitly marked plaintext. New exports have no plaintext fallback.

src/components/recovery-panel.tsx supplies Expo randomness, uses secure text inputs, clears form secrets and warns that a lost password cannot be recovered. No intentional password or key persistence or logging found in the inspected path. Typed arrays are cleared where implemented. JavaScript strings, OS snapshots, clipboard, keyboards and provider behavior cannot be guaranteed erased. No Android log capture performed.

- Chrome synthetic run restored legacy v7, confirmed ₹100, purchased ₹50, paid ₹60 and refunded ₹15. Downloaded format 2, rejected an incorrect password, canceled a valid preview, restored successfully and downloaded again after reload. Independently decrypted both files, checked image digests and compared all 30 tables. Card events in order were 10000, 5000, 6000 and 1500 paise.
- tests/cards-security.test.cjs checks confirmation, wrong password, altered header, unsupported parameters and ciphertext modification. tests/reliability.test.cjs checks failed replacement and abrupt desktop process exit with recovery and retry. tests/release-readiness.test.cjs adds a mixed-ledger round trip. See performance report for dimensions.
- Phone gate remains open. Exercise Directory.pickDirectoryAsync and File.pickFileAsync in src/components/backup-files.ts, cancellation, low storage, nonzero size, authentication, unsupported versions, damaged files, trusted v7 import, preview cancellation and successful restore. Force-stop during synthetic replacement only. On restart require the old or complete new snapshot, valid links, matching balances and no exposed secrets. Reject partial data.
