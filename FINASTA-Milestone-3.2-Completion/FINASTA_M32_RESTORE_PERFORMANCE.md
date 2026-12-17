# Restore measurements

Two encrypted round trips per size on Windows Node SQLite. All durations are ms. Open includes authenticated decryption and key derivation. Preview includes scratch validation. Replace includes a new validation and scratch restore, transactional destination replacement and comparison. Memory is cumulative process high-water RSS in KiB, including runtime and fixtures.

| Transactions | Open | Preview | Replace | Total | Peak RSS |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 288 / 260 | 11 / 11 | 25 / 24 | 324 / 295 | 151972 / 192080 |
| 118 | 259 / 252 | 16 / 16 | 30 / 32 | 305 / 300 | 163096 / 200772 |
| 2018 | 282 / 269 | 39 / 41 | 70 / 77 | 391 / 387 | 168892 / 209768 |
| 20018 | 333 / 312 | 304 / 309 | 502 / 590 | 1139 / 1211 | 271960 / 300088 |

The mixed fixture contains formal EMI schedules and allocation, transfers, savings, personal debt and receivables, income plan, budget history, settings, purchases, payment, refund and statement. Every cycle compared all 30 table images including rowids and ran integrity and foreign-key checks. Small file-size variation between samples comes from generated fixture values.

## Controlled desktop comparison

A separate interleaved comparison used the original recovery.ts from 752a7d1, then two changed runs, then the original again. Same 20,018-transaction generator and JS cryptography. Preview fell from 625 / 627 to 266 / 223 ms. Replace fell from 1320 / 1337 to 572 / 519 ms. Peak process RSS through restore was 351976 / 352068 versus 251028 / 252164 KiB. These are individual observations, not statistical or phone estimates.

Data inserts now bind up to 800 parameters per batch rather than issuing one statement per row. Table names and columns come from the validated local catalogue. Trigger restoration, deferred keys, row order, integer validation and exact replay checks remain mandatory. The validated scratch image supplies the exact v7 conversion rows to the destination. Row comparison avoids serializing both ledgers again. The approved digest is rechecked before replacement.

Wrong passwords, modified headers or ciphertext, unsupported schema and trusted legacy v7 compatibility have desktop coverage. Tests do not establish Android file provider, maximum-size, thermal or low-memory behavior. Large recovery still holds full JSON and database images in memory. Do not infer 32 MiB support on the phone from a 5.4 MB encrypted file.
