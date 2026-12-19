# Motorola acceptance

Motorola Edge 70, Android 17, 1220 × 2712. Authorized USB ADB, initially default server, later port 5076 following a USB reconnect. Only local.finasta.f55 was targeted. Before each install the harness checked the installed APK SHA-256 via pm path and sha256sum and the new file digest locally. The hash was checked again on the device. UI gates used uiautomator and foreground focus checks. No data clearing.

Commands with the selected device and test APK

```
adb install -r app-release.apk
adb shell am start -W -n local.finasta.f55/.MainActivity
adb shell am force-stop local.finasta.f55
adb shell pm path local.finasta.f55
adb exec-out uiautomator dump /dev/tty
adb exec-out screencap -p
```

- Updated the previous release with the first candidate. Immediate start reported UNKNOWN, WaitTime 736 ms. Home reconciled. Cold TotalTime 719 ms. Activity, Home, More, assistant, keyboard query and historical filter worked.
- Same-code reinstall with data retained. Start 1306 ms. A third installation used am start without -W then force-stop after about 240 ms plus ADB overhead. Android reported a running instance. PID existed. This demonstrates process recovery only. Cold relaunch 808 ms.
- Three further cold starts took 697, 681 and 700 ms. Each reconciled. History still showed seven entries. No nested transaction banner observed. Times are Android activity launch times, not database readiness.
- The separate synthetic load APK used the same native shell and first candidate plus a test-only filename guard, seed and revalidation. APK SHA-256 8103b5b5301f0612b570cddf8d8a3d6351a1a832a01760372020f6d7583cd086. Hermes literals verified for finasta-f56-21df98-load-test.db and finasta-f56-21df98-load-chat, with both normal chat and F55 / production database names absent. No seeding code in the checkout.
- Viewed the 1,000-entry ledger, enabled protected history, typed a food expense, resolved the missing account by name, reviewed and confirmed it. Sent ten further messages, expanded Earlier messages and scrolled the full ten-turn retained thread. Foreign and ambiguous currency prompts both requested an INR restatement.
- Encrypted chat unlock, backup and restore passed as detailed in report 08. Reinstalled the second rendering experiment with the original F55 filename, then returned to the selected first candidate after profiling. The delivered APK digest matched 442b41fe… and the original seven entries and Home totals reconciled again. Final cold start took 1088 ms. Background via `adb shell input keyevent HOME` then foreground launch returned HOT in 167 ms and totals reconciled.

Local evidence includes update1.png through update3.png, persist56.png, base/after/final Home, Activity and chat captures, loadactivity.png, expanded56.png, loadunlocked.png, backup56.png, preview56.png, restored56.png, check56.png and delivered56.png. Only aggregated synthetic evidence is published here.
