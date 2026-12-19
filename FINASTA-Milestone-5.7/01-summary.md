# Milestone 5.7

The selected Android build met all three scrolling targets on the Motorola Edge 70. The opening matched comparison used the same isolated seven-entry F55 ledger. Percentages are pooled janky frames over three paired scrolls per workload. Timing is median trial p95.

| Screen | M5.6 published | M5.6 measured again | Selected 5.7 | Repeat after installs | Measured p95 before → after |
|---|---:|---:|---:|---:|---:|
| Home | 21.03% | 22.52% | 0/562 (0%) | 0/446 (0%) | 28 → 11 ms |
| Assistant | 14.56% | 15.91% | 7/421 (1.66%) | 7/422 (1.66%) | 20 → 13 ms |
| Activity | 5.31% | 11.65% | 0/477 (0%) | 1/494 (0.20%) | 29 → 11 ms |

Repeated Android updates, force-stops, first installation and foreground checks revealed no startup collision. The original M5.5 trigger remains unproven. No SQLite or financial changes were required. 251 automated tests passed, no skips or failures. TypeScript, ESLint, Expo lint, APK, AAB and Hermes export passed.

Scope is the measured test builds and device. No production database, signing or release work. Read reports 02–03 for baseline, 04–06 for UI, 07–08 for startup, 09 for raw counts, 10–11 for verification and 12–13 for limits and delivery.
