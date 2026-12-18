# Physical Android rehearsal

Motorola edge 70, Android 17, 1220 × 2712, USB debugging. Matched the installed 5.4 acceptance APK hash to its previous report. Tested 5.5 as a separate standalone ARM64 package, local.finasta.f55, label FINASTA AI 5.5 TEST, version code 2. Previews and saves used synthetic fixtures. No app data clearing or production launch.

- Final APK SHA-256 9745AE7D10541FEF91FE7DB64E1486F15C1A231B76B08F531DD721F9BD0EFB7F
- Final AAB SHA-256 E38564510A5208DF245B29397AEB526A336247FACE79AFE379B86C8EBD6143EC

apksigner verified the APK. jarsigner verified the bundle. The APK had no Internet or microphone permission. Both contained the native FinastaKdf marker, encrypted chat controls and finasta-f55-test.db. Neither JS bundle contained the real or F54 filename. The installed APK matched the final hash. The test shell checks the SQLite path when available and initializes v8. This was a package, source and startup check. No direct sandbox extraction or independent on-device PRAGMA database_list was performed.

## Observations

1. The first isolated shell had omitted a junction for the native key module. Restoring it and rebuilding fixed the long wait for password derivation. An SDK 58 asynchronous file-write race then caused a false storage failure. See ENCRYPTION_ASSESSMENT for the correction and new regression.
2. Immediately after replacing the isolated APK in place and starting via ADB, one launch with LaunchState UNKNOWN showed “cannot start a transaction within a transaction”. A full stop and cold start recovered the empty synthetic ledger and existing encrypted vault without erasure. The wrong password was rejected and the right password worked. The startup error remains unresolved. A stopped-process launch and an in-place update are distinct cases.
3. Erased the prior vault. “Spent 300 bucks on food” requested INR. Enabling encrypted retention started empty. “Spent 10 dollars on food” requested restatement. The corrected adapter completed storage without the earlier failure.
4. Verified the known Core4Test.json fixture hash and M4Test v8 preview with three accounts, three transactions and zero transfers. Replaced only the synthetic F55 data. Restore completed, Home showed ₹1,465 after restart and the assistant was empty with no previous locked file.
5. Enabled history again. Last month returned no matches. Confirmed borrowing ₹500 in A. Repayment required a split, then showed ₹180 principal and ₹30 interest out of ₹210. Changed a ₹50 Food proposal to ₹350. Confirmed once, rejected repeated Confirm. A ₹200 credit-card purchase was presented as Add expense and left unsaved.
6. Cold restart showed ₹1,465 + ₹500 − ₹210 − ₹350 = ₹1,405 available. Remaining principal was ₹320. Income ₹2,000 and spending ₹400 gave net ₹1,600. Credit C stayed unknown. After password unlock the earlier preview was inactive. Another Confirm found no complete proposal.

7. Deleted the chat, restarted, unlocked and saw an empty thread. Turned retention off. Three additional cold starts preserved all displayed totals. The six-row Activity screen showed ₹180 principal and ₹30 interest for the repayment. Both scroll and tab-switch tests completed. Left the F55 test app on Home with retention off.

## Startup risk

The app initializes through SQLiteProvider and deduplicates by JS database object in src/core/database/index.ts. The installed Expo Android SQLiteModule caches connections by path and options. Multiple JS objects sharing a native connection during fast replacement is a hypothesis only. The initial error has no captured transaction trace. Do not infer a root cause or change transaction ownership without a controlled reproduction. Repeat foreground update, background update and killed-process update cases in an isolated profile before release.

## Build notes

Reused the installed Gradle cache and a disposable test signer. Initial attempts hit missing offline cache entries, disk exhaustion and a split PowerShell argument. Limited concurrency and used build temp space on D. Removed only disposable F54 and FM2b813 app build intermediates, preserving APKs, bundles, source and test evidence. Gradle reported deprecations. Final assembleRelease and bundleRelease succeeded. The AAB was verified on the host and only the APK ran on the device.
