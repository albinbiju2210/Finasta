# Proposal for approval · explicit income receipts

Design only. No migration number reserved. Coordinate with the existing proposed v7 classification and immutable income_plan_revisions design. Do not enable on schema v6.

## Relationship and limits

- Introduce immutable expected occurrences keyed by plan revision and expected calendar date, with plan ID, scheduled integer paise and creation time. Require uniqueness of the effective occurrence per plan and date. Generate on demand from the effective revision. Edits affect future unlinked dates only. Preserve superseded occurrences for audit.
- Add an income_receipt_allocations ledger with ID, occurrence ID, eligible transaction ID, positive integer paise, created timestamp, unique operation ID and optional unique reversal reference. Enforce foreign keys, index both lookup directions and restrict deletion. Require exact compensating reversals. Reject duplicate active links for a transaction and occurrence.
- Only user-confirmed eligible classified income can be linked. Exclude loans, returned principal, transfers, settlements, refunds, credit receipts and unclassified legacy rows. No inference by name, amount, category or date. No automatic backfill.
- In one SQLite write transaction validate eligibility and remaining capacity on both sides, insert allocations and verify totals. Reject over-allocation, conflicting retries, invalid reversals and unsafe sums. Roll back all parts on failure. Multiple genuine transactions may satisfy one occurrence. A split transaction may cover several occurrences. Excess stays unattributed. Require reversal before transaction corrections.

## Reporting and rollout

Compute received as net allocations and overdue as the unpaid remainder after the due date. Label unlinked amounts as unconfirmed. Count the source transaction only once in cash flow, independently of its links. Never create balance postings from links. Maintain separate transaction-date and occurrence-date views.

After approval, test fresh databases, upgrades through v6 and the revision migration, rollback/retry, concurrent writes, duplicate taps, partial receipts, splits, reversals, archive and edit history, leap dates, unchanged Home totals, native SQLite and offline restart. Create tables and constraints transactionally and write the migration marker last. Leave existing data and classifications unchanged.
