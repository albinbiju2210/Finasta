# EMI management

Commitments → Details → Payment history shows the unapplied balance. Keep it unapplied or explicitly allocate an amount up to the remaining capacity of the first unpaid installment, interest first. No second account debit. A closed loan has no eligible next installment. The latest eligible manual allocation can be undone before the associated payment. There is no automatic payoff, prepayment or refund policy.

Correct the latest eligible linked payment using the reviewed amount and date, or reverse and record again. A new snapshot records original due date, remaining installments, configuration and allocation count. Within one owner transaction the service checks the latest posting, links, schedule, principal and budget lock. It removes the live payment and expense, restores the previous loan state and optionally uses recordCommitmentPayment again. Original payment and transaction details remain in the journal. Failed replacement rolls back both legs.

src/core/commitment-payments.ts and emi-corrections.ts, src/components/commitment-model.ts and emi-actions.tsx, src/app/commitments/[id].tsx and [id]/payment.tsx. No change to flat or reducing formulas. Correct in reverse posting order. No inferred schedule for historical payments without a snapshot. Card-funded payments remain protected. Custom due-date overrides may require reversal and fresh review.
