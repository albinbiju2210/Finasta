# Automated checks and builds

In the temporary matching source tree a Node preload restricted DatabaseSync to memory and allowlisted synthetic files inside a dedicated evidence root and verified PRAGMA database_list. TEMP and TMP pointed there. PowerShell commands used after setting this guard were `$env:FINASTA_SCALE='1'` and `node --test --test-concurrency=1 tests/*.test.cjs`. **249 passed, 0 failed, 0 skipped, 0 cancelled** in 115988.7245 ms. Includes three new startup cases. tests/render55.test.cjs gained an Android Platform mock. Assertions are intact.

In the checkout `npm.cmd run typecheck`, `node_modules/.bin/eslint.cmd src --no-cache` and `node_modules/.bin/expo.cmd lint --no-cache` all exited 0. CI and EXPO_OFFLINE were set to 1.

In F55 with NODE_ENV=production, EXPO_OFFLINE=1, FINASTA_OFFLINE_RELEASE=1, existing test signing environment and JDK 21.0.12.1:

```powershell
node_modules/.bin/expo.cmd export --platform android --output-dir D:/FINASTA-F56-21df98/export --max-workers 2
Set-Location android
.\gradlew.bat --offline --no-daemon --max-workers=1 "-Dorg.gradle.jvmargs=-Xmx1536m -XX:MaxMetaspaceSize=512m" '-Pkotlin.compiler.execution.strategy=in-process' -I ../short.gradle -PreactNativeArchitectures=arm64-v8a :app:assembleRelease :app:bundleRelease
```

Export produced one 5.6 MB HBC. Gradle succeeded in 4m22s with deprecation warnings. apksigner verify --print-certs, aapt dump badging and jarsigner -verify passed for test artifacts. No INTERNET permission appeared in badging. Both archives contained FinastaKdf in DEX and a single matching Hermes bundle with magic c61fbc03c103191f and the F55 filename. No production filename literal in ASCII or UTF-16LE.

SHA-256 digests

- Test certificate b6d81586e7786cb2a1c189180d50e94293a8b32745d9fb00d211f6d1f147d8fd
- APK 442b41fe733183ed91d3ac75f3e94eab20b705d203cc2829de564b6c8137ad55
- AAB 11e92422a58d049b016623e4f21212460e6eb999aba1ad2f33ea459514b7a61d
- Embedded bundle fe0a5a97a93e7ef3776bdb83d548240447f94f8cfaf8010bedce8707b3befe22

Second rendering trial with identical startup code and test identity used the same Gradle command (3m14s), export to D:/FINASTA-F56-21df98/export-trial, and another matching temporary-tree run with 249 passed, 0 failed, 0 skipped (77247.8972 ms). The load-only APK used :app:assembleRelease alone (1m58s). The second trial produced these SHA-256 values.

- APK 06bb8b3c3ae3e52915ae63bca0a020545f7064950185947aef4d10cb475cccda
- AAB 8a988fe4024d2ce9e3ec2f82697146a37dd49037109f552f39a430cceda07019
- Embedded bundle 7842c8fe8ff6d1f696a540b1dc28624754d95f629d82c1dbc371754841a4b835

Compared the 135 source, 45 test and four script files in the selected test tree with the checkout, normalizing line endings. No differences. The selected isolated Android shell retained finasta-f55-test.db instead of the production name.
