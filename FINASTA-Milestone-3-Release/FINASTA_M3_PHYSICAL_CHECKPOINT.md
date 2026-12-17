# Physical checkpoint 1 — PARTIALLY COMPLETE

17 December 2026. This report supersedes the device-unavailable status of the original desktop reports. No production access. The owner connected an authorized Motorola Edge 70 with Android 17, arm64-v8a and 116 GB available. ADB showed exactly one device. In the current user profile, the separate package local.finasta.m3e70 was absent before installation. No profile switch or existing app replacement.

## Identity and startup

Installed the test APK with replacement disabled. On-device base.apk SHA-256 matched the release checksum. Acceptance signer matched. Package version 1.0.0 code 2. The bundle contains finasta-m3e70-test.db, with a startup filename guard and v8 schema checks. Android denied run-as on the release package. No direct query of the live private database path. Independently authenticated the phone-created export and verified schema v8 with zero accounts, transactions and card events.

ADB launch times measure activity start only. Fresh cold 2356 ms, hot resume 131 ms, cold after restore 750 ms and cold after settlement 743 ms. No Expo Go or Metro launch. Network permission absent. Airplane mode and device reboot not tested.

## Encrypted backup

The Settings screen saved and reread a 12,504-byte encrypted file in the dedicated Download/FinastaM3e70 folder. Device export timestamp 23:17:37 IST, picker first observed by 23:20:18. A sample at 23:19:51 still showed FINASTA in front. User interaction and ADB polling prevent an exact benchmark. Empty export took over two minutes before folder selection. This is a release concern. A memory sample during export showed 259,613 KiB PSS and 366,820 KiB RSS, not a peak.

On-device import rejected a missing password. A 21,266-byte encrypted synthetic v8 fixture selected at 23:22:25 reached a valid preview by 23:23:22. Confirmed 3 accounts, 5 transactions and 0 transfers before replacing the verified empty installation. Restore complete alert displayed. Both test files remain in the dedicated folder. No real records or credentials in Git.

## Reconciliation in INR

- Desktop restored the same input independently. Android cash A -526.01 and bank B -60.00 total -586.01. Card C due 75.00 reconciled from opening 100, purchase 50, payment 60 and refund 15. Home, Analytics and Budgets showed 35 spending for December. Activity all dates showed 56.01. Both personal principal balances 5,000. Savings 1.23 of 5, plan 90, EMI 510, paid 525 and principal remaining 498. These are restored observations, not on-device creation tests.
- Created M3Card on Android. It stayed unknown until explicit confirmation of 25. Attempted 26 from B, rejected with outstanding unchanged. Discarded unposted intent. Paid exactly 25 from B. Force-stopped before acknowledging the saved receipt. Reopened to one payment, the same receipt, M3Card zero, C still 75, A unchanged, B -85 and available -611.01. Monthly spending unchanged at 35. Left the saved receipt visible.
- Navigation, keyboard entry, hardware Back, background/foreground and force-stop after completed writes exercised. Native glass surfaces appeared noticeably darker than the earlier preview. Review contrast separately.

## Remaining work

Profile native backup stages without logging secrets. Do not reduce encryption parameters. Large and near-limit tests, wrong password, tampering, interrupted replacement and integrity checks on populated output remain pending. Complete direct creation and editing across modules, partial settlements, refund into credit, statement periods, reversals and relationship checks. No production identity, signing or activation approval. Keep release blocked.
