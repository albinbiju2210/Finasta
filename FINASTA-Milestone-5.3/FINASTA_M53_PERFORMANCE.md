# Observed performance

Desktop Node SQLite, 10,000 synthetic expenses at 11 paise each, one local run of tests/advanced-ai.test.cjs during Android build work. Times use performance.now. These are individual observations, not guarantees or an optimization comparison.

| Operation | Standalone test run | During full suite |
|---|---:|---:|
| 1,000 parses of a spelled-out fuel command | 45.68 ms | 133.13 ms |
| Category context and answer | 104.74 ms | 386.14 ms |
| Contextual list of five | 64.97 ms | 197.15 ms |
| Spending trend response | 94.26 ms | 359.64 ms |

The standalone test measured JavaScript heap 50,552,528 bytes before the parse loop and 57,499,784 after the responses, RSS 123,883,520 bytes. No forced collection or peak sampling. The category and trend assertions checked ₹1,100.00. Drill-down requests at most six rows to detect a unique match and displays five. Ordinary entry preparation and generic search still use Activity history.

Motorola edge 70, Android 17, isolated ARM64 build. Android am start -W reported cold launches of 1,486 ms after install and 730 ms after restore. These times exclude subsequent asynchronous financial rendering. More → FINASTA AI worked with Android accessibility selectors. Automated taps and accessibility-tree reads took 9.081 s combined, dominated by test tooling. That is not app-only latency.

During the assistant session after restore, dumpsys gfxinfo reported 1,602 rendered frames, 271 janky (16.92%), p90 44 ms and p95 57 ms. dumpsys meminfo reported 246,161 KB total PSS and 353,676 KB RSS. These are process-wide observations across navigation, keyboard input, scrolling and reviews. Investigate frame pacing on a controlled device run. No claim of smooth frame delivery or memory improvement.
