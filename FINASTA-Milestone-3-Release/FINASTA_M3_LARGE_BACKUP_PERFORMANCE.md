# Large backup rehearsal

Windows desktop, Node SQLite in memory, one instrumented run of tests/release-readiness.test.cjs with FINASTA_M3_LARGE=1. Native compilation was occurring on the same machine. Timings describe this run only.

The mixed ledger included 20,018 transactions, three accounts, a transfer, recurring budget history, savings contribution, formal EMI and allocation, personal borrowing and lending, mixed payment, card purchase, settlement, refund and statement, settings and an income plan.

| Measurement | Result |
| --- | ---: |
| SQLite pages × page size | 4,108,288 bytes |
| Encrypted JSON in memory | 5,417,030 bytes |
| Export | 350 ms |
| Encrypt | 1,100 ms |
| Decrypt | 1,027 ms |
| Preview validation | 3,027 ms |
| Restore including internal checks | 8,069 ms |
| Process RSS before export | 117,895,168 bytes |
| Process high water through restore | 346,120 KiB |

All 30 table images matched after restore. Both databases passed SQLite integrity and foreign-key checks. RSS includes the runtime, compiler and test fixtures. It is not an isolated encryption allocation. No disk picker or Android UI time is included.

The 32 MiB plaintext ceiling was not exercised. Hex encoding, decoded copies and scratch validation increase peak memory. Repeat near the supported maximum on the phone and measure process memory, free space, responsiveness, interruption, temperature and battery before approving that limit.
