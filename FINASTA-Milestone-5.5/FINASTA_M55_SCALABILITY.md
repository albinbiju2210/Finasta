# Synthetic scalability

Windows desktop, Node SQLite :memory:, v8 synthetic ledger only. Three interleaved pairs of fresh Node processes on the baseline and changed source. Each process grew from 1,000 to 10,000 to 50,000 Food expenses of 11 paise each on March 1. The session date was March 16, 2026. Values are medians in milliseconds except RSS. Each cell shows 5.4 → 5.5. These samples are too small to establish statistical significance.

| Operation | 1,000 | 10,000 | 50,000 |
|---|---:|---:|---:|
| Load all Activity | 17.39 → 9.64 | 82.95 → 94.07 | 591.94 → 590.42 |
| Group and total | 1.77 → 1.45 | 17.55 → 9.20 | 64.00 → 36.51 |
| Search food 99, expense | 1.38 → 1.20 | 12.50 → 10.97 | 55.06 → 44.53 |
| Read for selected entry | 9.06 → 0.83 | 85.45 → 0.86 | 541.39 → 0.51 |
| Latest five | 6.57 → 7.34 | 12.95 → 11.52 | 58.62 → 52.55 |
| Food summary | 6.13 → 4.46 | 35.68 → 34.04 | 181.41 → 167.07 |
| Context drill-down | 2.60 → 2.29 | 25.04 → 27.71 | 109.58 → 116.85 |
| 100 snapshot/recover cycles | 9.09 → 7.22 | 7.41 → 10.24 | 11.12 → 5.40 |
| Process RSS MiB | 114 → 112 | 150 → 129 | 340 → 229 |

The keyed read supplied bulk99 to loadActivity. The old function ignored the selection and materialized all rows. The new parameter uses a bound primary key, retaining the accounting projection and ordinary-edit eligibility checks. Card effects are ineligible for ordinary edits. Display labels still require full disambiguation. The keyed time excludes a complete chat, validation, posting and rendering. The baseline process held two full arrays. RSS includes the runtime and is sensitive to garbage collection.

FINASTA_SCALE=1 with node --test tests/scale55.test.cjs exercises all sizes. The default suite runs 1,000. The paired harness omitted the new-only missing-key assertion and checked bulk99 presence on both versions. The regression test also checks the exact selected record and a missing parameter, five-row cap, financial totals, 50-turn history bound, integrity and foreign keys. History timings measure serialization, excluding encryption and disk. Expense totals were ₹110, ₹1,100 and ₹5,500.

Full Activity, unmatched text selection and financial aggregates still scale with the input. Loading all Activity barely changed at 50,000. Context retrieval worsened at 10,000 and 50,000. Do not apply a row limit to financial totals. Pagination needs cross-page parity for classifications, signed totals, Unicode search and date groups.
