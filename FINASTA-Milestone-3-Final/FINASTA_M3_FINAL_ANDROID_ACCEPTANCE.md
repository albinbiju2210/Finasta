# Physical Android acceptance

Motorola Edge 70, Android 17, 1220 × 2712, ARM64. Standalone release tests over USB, synthetic records only. Previous installations retained. Test files in Download/M32Run18 include a plaintext synthetic v7 input. Treat that folder as disposable test material. Test files, passwords and binaries are excluded from Git.

## Backup and recovery build

Installed local.finasta.f32a without replacement. Schema 8, finasta-f32a-test.db. Installed APK SHA-256 matched cbc6fcca001f164245fefd4a0878891a0f747f1761a56c334cf576c60c6f3483. Cold launch 1,632 ms. This is the [3.2 build](../FINASTA-Milestone-3.2-Completion/SHA256SUMS.txt). Verified the identity by build inspection, package and installed digest. No private database path extracted from the non-debuggable app.

Android document picker, folder permission, encrypted writes and readback worked for four sizes. Empty preparation took 1.758 s. The 20,018-transaction export finished in 9.378 s excluding the picker. See [timings](FINASTA_M3_FINAL_BACKUP_PERFORMANCE.md) and [recovery](FINASTA_M3_FINAL_RESTORE_RECOVERY.md).

## Visual build

A separate ARM64 package local.finasta.f3v targets finasta-f3v-test.db. This preserves the original performance build and tests the Android-only surface correction separately. See [visual evidence](FINASTA_M3_FINAL_VISUAL_ACCEPTANCE.md). No production release or signing authorization.
