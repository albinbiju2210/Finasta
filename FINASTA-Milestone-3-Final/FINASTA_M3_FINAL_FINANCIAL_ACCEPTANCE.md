# Synthetic financial checks

## Restored M32

The 20,018-transaction data set retained 4 accounts, 1 transfer, 5 card events, 84 budget periods, 1 EMI payment and allocation, savings contribution, income plan, 2 agreements and 3 personal operations. Cash −₹538.89 and bank −₹20,00,085.24 sum to −₹20,00,624.13. One unknown card remained unknown. C has ₹100 opening + ₹50 purchase − ₹60 payment − ₹15 refund = ₹75 with one statement. Export replay gave integrity ok and no foreign-key violations. The separate 118-transaction fixture has ₹98.76 income, ₹123.39 expenses and −₹24.63 net, matching Android Activity.

## Direct F3V entries

1. Restored the encrypted 118-transaction input and cold-started. Home −₹574.63, no current month income or expenses, ₹4,980 owed and ₹5,000 receivable. Savings ₹1.23 of ₹5. EMI overview ₹525 payments and ₹498 principal outstanding.
2. Repaid ₹10 plus ₹2 interest, then collected ₹20 plus ₹3 interest through A with separate notes. Both confirmation screens recorded the splits. After restart, Home −₹563.63, outstanding ₹4,970 and ₹4,980. Analytics showed ₹3 income, ₹2 expenses, ₹1 net. The ₹11 account increase includes principal.
3. Refunded ₹5 against the old Tea purchase, then paid ₹10 from A. C moved ₹75 → ₹70 → ₹60. Original closed statement stayed ₹75. Home −₹573.63 and ₹3 income, −₹3 spending, ₹6 net. The current refund offsets expenses and the payment changed only funding and liability.
4. Added ₹8 Food to A, edited it to ₹9 and cold-started. History stayed at 125 entries. Home −₹582.63. Analytics ₹3 income, ₹6 spending (₹2 interest + ₹9 Food − ₹5 refund), −₹3 net. Activity all dates ₹101.76 − ₹129.39 = −₹27.63. The December budget includes an extra ₹5 prior-period interest adjustment explicitly called out in the UI. Spending went from ₹5 to ₹11 and remaining from ₹83,876.61 to ₹83,870.61. No double counting observed.

## Limits

Ordinary edits use UPDATE in transaction-service.ts. No separate ordinary edit audit trail established. TransactionSheet exposes account and description, no distinct method and notes fields. Savings-goals supports contributions but no dedicated withdrawal or correction command was found. EMI detail shows allocations. The normal payment screen leaves excess unapplied and does not offer reversal. The manual allocation service is called by developer tooling, excluded from these APKs. No substitute postings were created. Closed budget locks, card reversals and complex correction cases have automated evidence only for this run.

## Savings and EMI follow-up

A ₹1 contribution moved the restored Test goal from ₹1.23 to ₹2.23. The review explicitly states that contributions cannot be edited or withdrawn. After cold start Home remained −₹582.63 with ₹3 income and ₹6 spending.

Vehicle installment 2 showed ₹510 scheduled, ₹12 applied, ₹498 due. The phone accepted ₹520 from A, recorded ₹498 principal, ₹0 interest and ₹22 unapplied. Cold restart showed −₹1,102.63 available, ₹3 income and ₹6 spending, ₹1,045 total payments, zero principal and one completed loan. Cash decreased by the full payment. Review how a user can resolve the remaining ₹22 on a completed loan before release. No automated redistribution or accounting changes made.

Not exhaustive. No fresh goal or agreement origination, final personal settlement, manual EMI reassignment, card refund beyond zero, repeated provider failure or device process-death test during financial submission in this run.
