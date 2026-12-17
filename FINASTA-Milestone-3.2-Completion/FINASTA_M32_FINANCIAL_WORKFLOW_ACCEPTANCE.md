# Financial acceptance matrix

No fresh phone session in 3.2. Earlier physical results are in ../FINASTA-Milestone-3-Release/FINASTA_M3_PHYSICAL_CHECKPOINT.md. Distinguish previously restored values from newly entered operations.

| Module | Desktop evidence | Still required on Android |
| --- | --- | --- |
| Transactions | Model and service tests, persisted intent receipts, history, edit and closed-period restrictions. Chrome opened the ₹50 Food card purchase detail | Create and edit across methods and notes, inspect correction links and deletion restrictions, simulate repeated submission |
| Savings | Goal tracking, contribution rollback and account isolation tests. Restored ₹1.23 of ₹5 | Create goal, contribute and reconcile. No distinct withdrawal or contribution correction command identified in savings-goals.ts or the screen. Do not use negative expenses to simulate them |
| Loans | Flat and reducing schedules, interest-first partial payment, excess allocation and unknown balance tests. Restored ₹525 payment | Enter partial payment and allocate excess, compare remaining principal, inspect corrections, verify unknown handling |
| Personal agreements | Both directions, interest and principal separation, stale request, correction and reversal tests | Originate, repay and collect, including mixed interest and final repayment |
| Budgets | Closed-period locks, rollover, corrections and restored December spending ₹35 | Create, edit and advance synthetic periods. Try backdated changes and reconcile closed snapshots |
| Cards | Tests cover partial and exact payments, refunds, issuer credits, statement dates and reversals. Prior phone confirmed opening, overpayment rejection and one exact settlement | Enter direct purchases, partial payments, refunds into credit, due dates on independent statements, corrections and replay after interruption |

The 3.2 web run restored the encrypted synthetic fixture, requested a new encrypted download, navigated across the comparison pages and passed six repeated document navigations plus automatic Web Lock handoff. No change to financial formulas or classification rules.
