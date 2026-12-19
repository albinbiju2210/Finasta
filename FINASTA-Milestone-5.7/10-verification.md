# Automated verification and Android builds

Node 22.14.0, matching scratch sources, DatabaseSync guard preloaded through NODE_OPTIONS, TEMP and TMP restricted to the synthetic evidence area. Guard restricts file-backed adapters to named synthetic files beneath that root and checks PRAGMA database_list. Command `$env:FINASTA_SCALE='1'` then `node --test --test-concurrency=1 tests/*.test.cjs`. 251 passed, 0 failed, 0 skipped, 0 cancelled in 180398.965 ms. Two new regression tests plus the existing 249. Real Node SQLite for ledger tests. Mocked host rendering for component assertions.

Offline SDK 58, JDK 21, ARM64, Gradle 9.4.1, NODE_ENV=production, EXPO_OFFLINE=1 and FINASTA_OFFLINE_RELEASE=1. Existing nonproduction signing environment only.

```powershell
.\gradlew.bat --offline --daemon --max-workers=1 "-Dorg.gradle.jvmargs=-Xmx1536m -XX:MaxMetaspaceSize=512m" '-Pkotlin.compiler.execution.strategy=in-process' -I ../short.gradle -PreactNativeArchitectures=arm64-v8a :app:assembleRelease :app:bundleRelease
```

A built in 2m13s. B built in 1m25s. Gradle deprecation warnings remain. apksigner verify --print-certs, aapt dump badging and jarsigner -verify checked test binaries. Each APK/AAB pair had matching embedded Hermes bytecode, native FinastaKdf and the test DB name, without a production database literal. No INTERNET permission in badging.

SHA-256

- A APK aab6f80700bcef14dd222d127e2879e6acf08c6861e9b1db08f7d5bb9dd07e8a
- Selected B APK 07ad8c701c24296ee7368211a945f1b52e408b889bdadf61f42c54b09881bd89
- Selected B AAB 7fc7fe255e5ea775a373582150e8b9e0269ed21abdbea4d50b5d64da097379cd
- B Hermes 2a3b578c760c5dff8da5b9f69e2121d431c9f078ecc47ed660656d0ca7575a3d
- Test signer b6d81586e7786cb2a1c189180d50e94293a8b32745d9fb00d211f6d1f147d8fd

In C:/Projects/Finasta with CI and EXPO_OFFLINE set to 1, npm.cmd run typecheck, node_modules/.bin/eslint.cmd src --no-cache and node_modules/.bin/expo.cmd lint --no-cache exited 0. The scratch tree initially lacked eslint.config.js. After copying the existing config the lint check also passed there.

Fresh install fixture used the same B rendering code, isolated application ID local.finasta.f57, a separate label, scheme, SQLite filename and chat file and test-only checked seed. Same Gradle command with :app:assembleRelease only, 6m19s. APK SHA-256 177bfa09cfcfcd24d76bd2b360cf5a64cf1d6998a5fcececcfeadf4c2c9c2b4f. aapt and apksigner confirmed label FINASTA 5.7 TEST, code 2, same test signer and local.finasta.f55.MainActivity class within the F57 package. HBC contained finasta-f57-df4e5c2-load-test.db and finasta-f57-df4e5c2-load-chat. Neither F55 nor production DB literal was present. All harness-specific source substitutions were outside the checkout.

Offline `node_modules/.bin/expo.cmd export --platform android --output-dir D:/FINASTA-F57-df4e5c2/export --max-workers 2` in the restored F55 shell produced entry-eadcdfc251674b593570a040e134dfa5.hbc (5.6 MB), magic c61fbc03c103191f. Verified F55 name present and no production filename. All 135 source, 47 test and four script files matched the scratch tree after EOL normalization. The 135 F55 sources matched after substituting only the test DB identity.
