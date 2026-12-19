# Android startup checks

USB ADB on local port 5076 targeted the authorized Motorola. Before each replacement the harness checked the installed base APK via pm path and sha256sum, and verified the incoming local SHA-256. The device digest was checked again after launch. Foreground and UI assertions verified balances and History. App data was never cleared.

```
adb install -r app-release.apk
adb shell am start -W -n local.finasta.f55/.MainActivity
adb shell am force-stop local.finasta.f55
adb shell input keyevent HOME
adb exec-out uiautomator dump /dev/tty
```

Standalone F55, Android v8 ledger finasta-f55-test.db. Baseline cold TotalTime 916 ms. Trial A immediately reported an already-running activity and UNKNOWN launch state. Cold 747 ms. Selected B over A returned UNKNOWN with WaitTime 878 ms. Cold 720 ms.

Three further same-version B replacements all passed. First and third immediately returned UNKNOWN with waits of 1076 and 185 ms. In cycle two am start without -W was followed by approximately 240 ms plus ADB overhead, a live PID check, force-stop and a successful cold recovery. Android reported a running top instance, so the exact SQL stage was not known. The next three cold starts after Activity took 703, 694 and 679 ms respectively. A background and return reported HOT in 131 ms. All checked Home balances and Activity counts reconciled. No collision screen was observed. These activity times do not measure database readiness. This sequence tests sideloads, not store-delivered version changes.

First installation was distinct. pm list packages -u local.finasta.f57 returned no package before adb install load.apk without -r. Launch via `adb shell am start -W -n local.finasta.f57/local.finasta.f55.MainActivity` returned COLD TotalTime 1725 ms. The test-only application checks its SQLite path before initializing v8 and inserting 1,000 synthetic records, then re-enters initialization to verify the ledger. No production path fallback. Cold opening this larger fixture after the first stress test also succeeded.

F57 cold starts included 866 ms before export, 814 ms before editing, 993 ms after reversal, 826 ms before import and 816 ms on restored data. Every initialization executes the existing foreign_key_check and integrity_check through the v8 validation code. Desktop regression assertions independently run both pragmas.
