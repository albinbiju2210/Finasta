# Production signing pending

Owner requested deferral. No confirmed production package, matching credential or trusted release certificate was configured. No new production key, upload or production build. Version 1.0.0, code 2. app.config.js uses FINASTA_PRODUCTION_PACKAGE for release identity and FINASTA_OFFLINE_RELEASE=1 for offline packaging. Confirm FINASTA branding before release. app.json references icon.png, Android foreground, background and monochrome layers, and splash-icon.png at 76 on #f6f6f6. These template assets have no production approval.

Follow the [owner-controlled release job](../FINASTA-Milestone-3.2-Completion/FINASTA_M32_SIGNING_REPORT.md#owner-controlled-release-job) after confirming the package and signing lineage. Recheck final merged permissions and assets on the actual release.

## Test artifacts only

See SHA256SUMS.txt for local APK and AAB file digests. Offline ARM64 Gradle assembleRelease and bundleRelease passed. aapt2 verified local.finasta.f3v, FINASTA M3 VISUAL TEST, version 1.0.0 (2), only internal receiver permission, no debug flag. Both embedded JS bundles contain finasta-f3v-test.db and FinastaKdf. Neither contains the production filename or database-test literal. Neither archive contains a .db file.

apksigner v2 and jarsigner verified the test signatures. Both certificate SHA-256 fingerprints match 13585e6d189e2217155de34d119aa2c77eda97aba2bf7da1f8d47c7e9c7eaac9. Acceptance-only self-signed certificate. Expected AAB warnings include untrusted chain, short expiry, missing timestamp and unsigned POSIX attributes. Never distribute as production.
