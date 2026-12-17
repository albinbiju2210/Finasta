# Build and signing

The local completion directory contains FINASTA-M32-1.0.0-2-arm64-TEST.apk and FINASTA-M32-1.0.0-2-arm64-TEST.aab. SHA256SUMS.txt accompanies them in Git. Binaries are ignored.

Offline Gradle assembleRelease and bundleRelease passed in 6m 47s. Release JS, React Native and Expo SQLite packaged for arm64-v8a. Both embedded bundles SHA-256 474f80066255aa9ce4ef842a46506d97d4c9299e61690c6057ddbb14fb9e4fe9. Both contain finasta-f32a-test.db, native FinastaKdf code and JS references. No production database literal, database-test route literal or packaged database or signing file found. The release compiler mapping contains SCrypt.generate. APK minimum SDK 24, target 36, compile 37. aapt2 showed only the internal dynamic receiver permission, no debuggable flag and allowBackup=false.

apksigner verified APK v2 with one RSA 3072 acceptance signer. jarsigner verified the AAB and keytool confirmed the same certificate SHA-256 0c8f3fcde93db3edea5e1baf89033c080c850d91502bf1c325d7088de02bc0aa. Short-lived self-signed certificate, untrusted chain, no timestamp and unprotected POSIX attributes warned. Test signing only. No configured production identity or legitimate release credential was available. No production key created or replaced.

## Owner-controlled release job

1. Verify prior package, version, authorized upload certificate and app signer fingerprints with the owner. Check whether Play App Signing is in use. Stop without proof of continuity.
2. Supply the approved FINASTA_PRODUCTION_PACKAGE and FINASTA_OFFLINE_RELEASE=1 in a clean protected workspace. Use approved assets, version and supported architectures. Exclude test timings, fixtures, developer routes and acceptance overrides. Generate the native Android project with Expo prebuild for Android.
3. Provision the existing protected keystore using a secret manager and a private temporary path. In generated app Gradle, define signingConfigs.release using storeFile, storePassword, keyAlias and keyPassword from protected job inputs. Assign buildTypes.release.signingConfig to it. Reject missing values or a debug/test certificate. Do not commit generated credentials.
4. Run gradlew.bat :app:assembleRelease :app:bundleRelease. Run apksigner verify --verbose --print-certs on the APK, jarsigner -verify and keytool -printcert -jarfile on the AAB. Compare fingerprints and review aapt2 dump badging and permissions. Calculate SHA-256 after signing. Verify update continuity and acceptance in isolation first. No public upload or real migration.

See [Android signing](https://developer.android.com/studio/publish/app-signing), [Expo configuration](https://docs.expo.dev/versions/v58.0.0/config/app/).
