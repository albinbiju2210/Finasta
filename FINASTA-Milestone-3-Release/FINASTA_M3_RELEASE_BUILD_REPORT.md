# Release build and signing verification

**Internal test only. Do not distribute.** Standalone release APK and AAB produced in 13m 48s, 505 Gradle tasks. Files live alongside this report in the original local output folder. The two binaries are Git-ignored. See SHA256SUMS.txt for exact filenames and digests.

## Build provenance

- Windows, Expo SDK 58, Android prebuild in a fresh isolated copy. FINASTA_OFFLINE_RELEASE=1, production JavaScript, no dotenv. Offline Gradle :app:assembleRelease :app:bundleRelease, two workers, arm64-v8a only. CMake path and deprecated Gradle warnings did not prevent packaging.
- Isolated overrides in generated build workspace only. Package local.finasta.m3e70, name FINASTA M3 TEST, scheme finastam3e70, version 1.0.0 code 2, compile 37, target 36, minimum 24. Replaced the source database constant with finasta-m3e70-test.db. Excluded database-test.tsx and its protected registration. Prebuild updated native run scripts there. No test entries seeded. New test file added after build copy is outside the application graph.
- APK manifest inspection via aapt2 showed allowBackup=false, no debuggable flag and only the signature-scoped local dynamic receiver permission. No network, broad storage, vibration or overlay permission. app.config.js disables OS backup and applies the permission exclusions only to the explicit offline profile. Normal development can use Metro.
- Both packages include libexpo-sqlite.so and identical 4,105,976-byte embedded JS bundles with SHA-256 a2feac364068ef386e86e6fad800c7cbeedf3d1b37e590aed594bee833fa7106. The isolated database literal is present. The production filename and database-test route literals are absent. No packaged .db, .jks, .keystore or .p12 found. Static evidence only. Startup, picker, native linking at runtime and offline use require the device.

## Signature checks

A disposable RSA 3072 acceptance credential replaced the generated template's debug signing selection in the isolated release variant. apksigner verified one v2 signer. jarsigner verified the AAB. keytool confirmed identical certificate SHA-256 893e7e365345d4c0532ce8af4185a9308aa870d10cd0ccdd7a07cb7ce73fac67, CN=FINASTA Acceptance Only. JAR warnings include self-signing, untrusted chain, expiry within six months, no timestamp and ignored POSIX attributes. This credential is unsuitable for deployment or update continuity.

## Required production procedure

1. Owner confirms the real application ID, prior signer fingerprint and version history, approved icon, target devices and version increment. No production signer was configured. Never substitute this test key or the generated debug key.
2. In a protected release job, provision the existing authorized upload or app signing material from secure storage. Use runtime secrets and a release-only Gradle signing configuration. Fail on missing inputs or a fingerprint mismatch. Keep all credentials outside source and logs.
3. Use an approved production configuration in a clean release workspace. Exclude the developer route and all test identities, retain the offline permission policy and inspect the final manifest. Build required ABIs and both release formats. Verify signatures, package, version, bundle contents and hashes independently. Test an isolated signed upgrade with synthetic data. Follow the migration runbook before any real activation. No Play upload.

References include [Android signing](https://developer.android.com/studio/publish/app-signing) and [Expo app configuration](https://docs.expo.dev/versions/v58.0.0/config/app/).
