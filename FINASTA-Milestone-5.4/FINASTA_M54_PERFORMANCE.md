# Performance observations

Used an identical Node SQLite harness before and after the query changes. New :memory: fixtures held 10,000 synthetic Food expenses of 11 paise on March 1, 2026. Same session date March 16, same order, same installed dependencies, performance.now around each call. The category total was ₹1,100 in both runs. Times are single observations on this Windows machine. They do not establish percentiles.

| Operation | 5.3 ms | 5.4 ms |
|---|---:|---:|
| Category total | 35.7 | 35.9 |
| Contextual drill-down | 25.0 | 23.0 |
| Spending trends | 34.9 | 33.1 |
| Generic latest five | 111.4 | 12.5 |
| Prepare ₹12 Food expense | 117.2 | 9.9 |
| Confirm that expense | 105.1 | 5.9 |
| 100 snapshot/recover cycles | 9.36 | 7.86 |

The generic query previously materialized Activity before filtering and truncating. listing.ts requests five rows in SQL. The create path previously loaded all entries twice across proposal and execution. It now fetches active accounts and categories, validates the same input and performs the duplicate lookup. The confirmation still repeats service validation. No formula or integrity verification was removed.

The history probe supplied 15 turns in each of five threads and measured serialization and recovery of the bounded ten turns each. It excluded disk and rendering. Measurements preceded a final additional check requiring explicit amount input while editing. The existing edit, reverse, transfer and some goal paths can still load long histories. SQL filtering can scan the database even when five rows are returned. No new indexes, schema or caching layer. Android frame and memory observations belong in ANDROID_ACCEPTANCE.
