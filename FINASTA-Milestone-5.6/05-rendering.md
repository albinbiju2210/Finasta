# Android rendering comparison

Motorola Edge 70, same 7-row synthetic F55 database, Android 17, standalone ARM64 test release, same package, signer and version code. Base is the previous build. After is the first candidate. Final denotes the second experiment in the local capture names. Load is a separate stress sample on the first candidate with 1,000 transactions or an expanded ten-turn chat. Load cannot be compared directly to the other datasets.

Each matched run started cold, opened Activity, returned Home, alternated tabs, opened the assistant, typed “Show my transactions last month” and scrolled the response. Each scroll and navigation test used three separately reset trials. Query was measured once and includes keyboard and automation overhead. Commands inside each workload:

```
adb shell dumpsys gfxinfo local.finasta.f55 reset
adb shell "input swipe 600 2130 600 510 425; sleep 0.45; input swipe 600 540 600 2230 425"
adb shell dumpsys gfxinfo local.finasta.f55
adb shell dumpsys meminfo local.finasta.f55
```

Navigation substituted `input tap 610 2524; sleep 0.80; input tap 120 2524; sleep 0.80`. The harness waited 650 ms and checked foreground package before capture. Jank uses the primary counters summed over frames. Percentiles are medians of trial percentiles. Slow counters are summed and can overlap. No display settings changed. Frame counts vary. No component-level timing or controlled thermal state.

| Build | Workload | Janky / frames per trial | Pooled jank | p50 / p90 / p95 / p99 ms | Slow UI / issue draw | GPU p95 ms |
|---|---|---|---:|---|---|---:|
| base | activity | 22/169, 33/136, 32/138 | 19.64% | 18 / 19 / 20 / 24 | 0 / 87 | 12 |
| base | home | 27/173, 31/152, 32/138 | 19.44% | 18 / 20 / 20 / 21 | 0 / 90 | 11 |
| base | nav | 4/219, 2/221, 2/223 | 1.21% | 11 / 18 / 19 / 30 | 6 / 8 | 9 |
| base | chat | 26/148, 22/152, 23/153 | 15.67% | 22 / 34 / 40 / 46 | 36 / 71 | 12 |
| base | query | 25/113 | 22.12% | 22 / 34 / 44 / 57 | 4 / 25 | 23 |
| after | activity | 4/175, 7/141, 13/136 | 5.31% | 14 / 19 / 19 / 21 | 0 / 24 | 12 |
| after | home | 30/169, 33/156, 35/141 | 21.03% | 19 / 20 / 21 / 23 | 0 / 98 | 11 |
| after | nav | 3/213, 2/224, 3/222 | 1.21% | 10 / 15 / 18 / 32 | 6 / 8 | 9 |
| after | chat | 24/138, 18/138, 19/143 | 14.56% | 15 / 19 / 20 / 24 | 0 / 61 | 13 |
| after | query | 10/109 | 9.17% | 17 / 34 / 48 / 57 | 3 / 10 | 23 |
| final | activity | 12/164, 13/142, 12/135 | 8.39% | 11 / 16 / 17 / 19 | 1 / 37 | 8 |
| final | home | 31/164, 29/157, 32/135 | 20.18% | 18 / 19 / 20 / 22 | 0 / 92 | 11 |
| final | nav | 4/214, 2/221, 2/219 | 1.22% | 11 / 13 / 16 / 28 | 6 / 8 | 9 |
| final | chat | 22/140, 25/140, 26/138 | 17.46% | 13 / 21 / 23 / 29 | 0 / 73 | 11 |
| final | query | 2/108 | 1.85% | 13 / 21 / 21 / 24 | 1 / 2 | 17 |
| load | activity | 7/174, 16/156, 17/154 | 8.26% | 16 / 26 / 27 / 34 | 13 / 40 | 11 |
| load | chat | 1/185, 2/192, 3/185 | 1.07% | 18 / 20 / 20 / 24 | 0 / 6 | 11 |

M5.5 previously reported 21.87% overall, 61 ms p95, Home 0.72%, Activity 19%, assistant 18.35% and assistant p95 25 ms. Its earlier dataset and mixed run differ. The new baseline is the comparison point. No pooling of percentiles or claim of reproducing the old overall workload.

Activity already used a virtualized SectionList with windowSize 7 and batches of six. The filtered data calculation was memoized. Memoized rows and a stable renderer now preserve item identity and the deferred search guard. The assistant already isolates typing and caps a thread at ten turns. Android now clips offscreen scroll children. No change to input eligibility or financial operations. Matching slow issue-draw counts and frame misses, including on Home with zero slow UI-thread counts, motivated testing hardware caching for the decorative gradients. Counters cannot identify the cost of an individual blur or shadow. Both experiments preserve blur, gradients, shadows, the moving selection lens, typography, accessibility labels and press handlers. The first caches the film on rows and controls. The second caches the composite on small controls and the film on row, balance and metric cards.

**Decision.** Retain After. The second experiment (local label Final) clipped shadows on Analytics and Change history. Frame counters cannot justify that regression. On the first candidate PSS/RSS after the chat was 252776/362152 KiB versus 271283/379160 KiB before. These single samples are not a leak test. The Home-to-assistant harness took 9522 ms versus 9287 ms with two taps and UI dumps included. The large-ledger and expanded thread samples are separate from the matched performance claim.
