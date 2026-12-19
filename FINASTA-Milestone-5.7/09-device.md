# Physical frame measurements

Motorola Edge 70, Android 17, 1220 × 2712, standalone offline ARM64 release, local.finasta.f55 1.0.0 code 2, same test signer. Same seven entries across the matched runs. No refresh, animation, thermal or GPU settings were changed. Base is M5.6. After is rejected trial A. Final is selected B. Repeat is B after additional update, cold start, resume and navigation. Full denotes the expanded ten-turn F55 chat. Load uses a larger separate test package.

From cold launch, open Activity and measure three paired swipes, return Home and repeat, alternate tabs in three pairs, then open the assistant through More. Type “Show my transactions last month”, dismiss the keyboard, send and scroll the resulting conversation in three pairs. The query is a single sample including UI automation. Repeat includes a prior resume. Warm scroll data uses these commands per trial with 650 ms before reading counters.

```
adb shell dumpsys gfxinfo local.finasta.f55 reset
adb shell "input swipe 600 2130 600 510 425; sleep 0.45; input swipe 600 540 600 2230 425"
adb shell dumpsys gfxinfo local.finasta.f55
adb shell dumpsys gfxinfo local.finasta.f55 framestats
adb shell dumpsys meminfo local.finasta.f55
```

Navigation used input tap 610 2524 then input tap 120 2524 with 800 ms after each. Primary janky counts are summed and divided by summed frame counts. Percentiles are medians of per-trial percentiles. Slow counters can overlap. No use of legacy jank as the acceptance metric. Separate framestats runs used zero-flag samples only. They cover different numbers of frames from the primary counters.

| Build | Workload | Janky / frames per trial | Pooled jank | p50 / p90 / p95 / p99 ms | Slow UI / issue draw | GPU p95 ms |
|---|---|---|---:|---|---|---:|
| base | activity | 10/180, 15/136, 28/139 | 11.65% | 17 / 29 / 29 / 31 | 0 / 53 | 17 |
| base | home | 33/165, 35/150, 34/138 | 22.52% | 19 / 27 / 28 / 30 | 0 / 102 | 16 |
| base | nav | 3/216, 1/224, 1/223 | 0.75% | 11 / 15 / 19 / 24 | 2 / 5 | 9 |
| base | chat | 21/138, 22/142, 24/141 | 15.91% | 15 / 19 / 20 / 24 | 0 / 67 | 12 |
| base | query | 6/104 | 5.77% | 15 / 34 / 48 / 61 | 3 / 5 | 24 |
| after | activity | 2/186, 1/135, 29/136 | 7.00% | 12 / 15 / 16 / 18 | 1 / 32 | 9 |
| after | home | 27/164, 33/151, 31/135 | 20.22% | 19 / 23 / 32 / 38 | 2 / 91 | 17 |
| after | nav | 2/216, 2/221, 2/219 | 0.91% | 6 / 11 / 12 / 32 | 6 / 6 | 9 |
| after | chat | 21/139, 21/141, 19/141 | 14.49% | 12 / 25 / 27 / 32 | 4 / 61 | 15 |
| after | query | 3/107 | 2.80% | 6 / 10 / 11 / 23 | 2 / 3 | 6 |
| final | activity | 0/190, 0/144, 0/143 | 0.00% | 8 / 10 / 11 / 11 | 0 / 0 | 5 |
| final | home | 0/210, 0/174, 0/178 | 0.00% | 9 / 11 / 11 / 12 | 0 / 0 | 5 |
| final | nav | 3/217, 2/224, 3/227 | 1.20% | 11 / 11 / 20 / 23 | 7 / 5 | 9 |
| final | chat | 2/140, 0/140, 5/141 | 1.66% | 6 / 10 / 13 / 18 | 5 / 7 | 6 |
| final | query | 2/104 | 1.92% | 7 / 17 / 17 / 18 | 1 / 2 | 13 |
| repeat | activity | 1/143, 0/175, 0/176 | 0.20% | 9 / 11 / 11 / 12 | 0 / 1 | 6 |
| repeat | home | 0/172, 0/140, 0/134 | 0.00% | 9 / 10 / 11 / 14 | 0 / 0 | 5 |
| repeat | nav | 2/222, 2/231, 2/231 | 0.88% | 11 / 22 / 25 / 65 | 5 / 6 | 15 |
| repeat | chat | 2/140, 1/143, 4/139 | 1.66% | 7 / 10 / 12 / 19 | 6 / 7 | 6 |
| repeat | query | 3/102 | 2.94% | 11 / 17 / 17 / 17 | 2 / 1 | 13 |
| full | chat | 1/184, 0/196, 0/192 | 0.17% | 5 / 8 / 9 / 15 | 1 / 0 | 4 |
| load | activity | 0/179, 1/184, 1/184 | 0.37% | 12 / 12 / 13 / 19 | 2 / 0 | 8 |
| load | loading | 5/121 | 4.13% | 7 / 22 / 36 / 109 | 4 / 3 | 8 |
| load | arrival | 2/84 | 2.38% | 8 / 13 / 16 / 32 | 2 / 2 | 8 |

After short chat, PSS/RSS in KiB was 249763/359752 baseline, 258768/368924 A, 193727/304816 B. After separate Home scrolls PSS changed from 294037 to 239942, Activity from 251141 to 219763, assistant from 258135 to 198559. These snapshots cannot establish leak freedom. No useful GC logs were available from the short process-scoped logcat windows. No causal claim about GC. No screenshot or private device log is included.

Local evidence names include base, after, final and repeat plus workload and trial number, separate framestats extracts and synthetic screen captures. After the repeat chat the process reported PSS 201190 KiB and RSS 311112 KiB. All screen and log artifacts stay out of Git. An incidental overlay in a rejected experiment's temporary Home capture was discarded.
