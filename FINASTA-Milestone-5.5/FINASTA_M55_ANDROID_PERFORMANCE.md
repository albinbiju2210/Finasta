# Motorola edge 70 • Android 17

## Mixed assistant workflow

| Metric | 5.4 original | 5.5 physical |
|---|---:|---:|
| Frame deadlines missed | 406 / 1,605 | 487 / 2,227 |
| Janky frames | 25.30% | 21.87% |
| p90 | 48 ms | 48 ms |
| p95 | 65 ms | 61 ms |
| Process PSS | 196,452 KiB | 230,092 KiB |
| Process RSS | 303,624 KiB | 338,416 KiB |

After synthetic restore and cold launch, the phone followed the 5.4 sequence through More, retention, last month, borrowing, interest clarification, repayment, expense correction, duplicate confirmation and unconfirmed card purchase. Sampled Android dumpsys gfxinfo and meminfo before restart. 5.5 p50 was 22 ms and p99 81 ms. Retention now includes password input and encryption. Frame counts, keyboard events and elapsed times differ. This is a single historical comparison with a 3.43 percentage point decrease in jank and increased PSS. It does not establish causation. The <10% jank and ≤16.7 ms ordinary p95 goals were missed.

## Paired controls on the same phone

Rechecked the existing 5.4 test APK and compared the updated 5.5 APK with six synthetic Activity rows, matching Home totals, no retained messages and no network permission. Reset gfxinfo before each sample. Each scroll comprised two opposite 425 ms swipes separated by 450 ms. Navigation tapped Activity and Home 800 ms apart. Three trials per package for each segment. One input query per package used “Show my transactions last month” before the chat swipes. Jank is summed missed frames divided by total frames. Percentiles are medians of each run's Android-reported percentile, in ms. Values show 5.4 → 5.5.

| Segment | Missed / rendered | Jank | p50 | p90 | p95 | p99 |
|---|---|---|---|---|---|---|
| Home | 8/549 → 4/556 | 1.46% → 0.72% | 18 → 18 | 21 → 19 | 26 → 20 | 29 → 25 |
| Activity | 81/425 → 84/442 | 19.06% → 19.00% | 15 → 15 | 20 → 19 | 21 → 21 | 24 → 23 |
| Tab pair | 5/662 → 6/662 | 0.76% → 0.91% | 10 → 6 | 15 → 15 | 18 → 18 | 32 → 31 |
| Assistant scroll | 73/461 → 78/425 | 15.84% → 18.35% | 21 → 17 | 34 → 24 | 38 → 25 | 46 → 30 |
| Query and keyboard | 25/120 → 20/120 | 20.83% → 16.67% | 21 → 22 | 46 → 36 | 73 → 61 | 81 → 65 |

The second chat scroll sample series had fewer long frames but more missed deadlines. A deadline count is not a fixed 16.7 ms threshold. Refresh policy and temperature were uncontrolled. PSS after paired controls was 283,663 → 272,107 KiB. RSS was 390,576 → 385,708 KiB. These samples do not establish a memory trend.

## Responsiveness and attribution

The initial 5.4 paired cold launch measured 956 ms. Repeated 5.5 reconciled launches after erasing chats measured 782, 750 and 802 ms in am start -W. Home through More into the assistant took 9,583 → 9,627 ms including slow UIAutomator dumps. Those times include waiting on ADB.

The mixed 5.5 sample counted 479 slow draw-command submissions, 208 slow UI-thread frames, 91 missed vsyncs and three slow bitmap uploads. Counters may overlap. Activity recorded 84 slow command submissions and zero slow UI-thread frames. Assistant scroll recorded 78 slow submissions and zero slow UI-thread frames versus 73 and 40 on 5.4. This points to native drawing work during scrolling, even after reducing React updates. It does not isolate a particular blur or shadow. GPU p95 for the mixed run had an implausible histogram overflow reading and is excluded. Collect RenderThread and system frame traces before further compositing changes. Large-device-ledger and sustained thermal tests remain outstanding.

In a separate warm Activity-to-Home check, the first sampled Home crop matched the baseline in each attempt. Host elapsed times including input, foreground verification, screenshot transfer and resizing were 919/961/948 ms for 5.4 and 969/924/982 ms for 5.5. These are upper observations only. Sampling was too slow to resolve a change in time to first paint.
