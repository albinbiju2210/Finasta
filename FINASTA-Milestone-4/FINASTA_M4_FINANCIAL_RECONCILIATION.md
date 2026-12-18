# Reconciliation on isolated SQLite

Amounts below are integer paise. See tests/core-completion.test.cjs for executable assertions.

| Scenario | Result |
|---|---|
| Tracking | 800 saved less 300 withdrawn gives 500. Replace withdrawal with 200 then contribution with 600 for 400. Reverse withdrawal to finish at 600. Cash and Activity remain zero. |
| Spending | Original 100 changed to 250. Spending 250 and cash −250 return to zero on reversal. Three journal events. A stale edit and stale delete fail. |
| Flat EMI | 52500 paid once. Allocate 1200 of excess to the next installment, leaving principal 49800 with cash still −52500. Undo then invalid replacement leaves cash −52500. Replace with 1200, of which 1000 is expense and 200 principal. Reverse restores zero cash and initial schedule. |
| Final installment | 1500 left over. Reject earlier correction. Partial replacement reopens 49800 principal. Reverse both in order to recover the initial due date. |
| Income | Two receipts total 350 in both linked and overall income. Reject duplicate assignment. Unlink first and edit it, leaving 250 linked. Revisions produce 3000 forecast over three months including completion. |
| Recovery | All table images equal after authenticated restore including note and withdrawal. SQLite integrity ok, no foreign-key violations. Damaged receipt and savings histories block export. |

Unchanged regression coverage includes card settlements, transfers, refunds, debt principal and interest, unknown balances, closed spending and budget snapshots. These are synthetic test assertions, not a reconciliation of personal records.
