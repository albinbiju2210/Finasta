# Action registry

The actions table supplies the operation key, confirmation level and title. Draft is a field vocabulary, not a trusted executable request. editable limits modifications per key. prepare narrows by operation and constructs typed service inputs. Unresolved values raise Prompt. Only a validated proposal has confirmation text. Every execution must return a record or operation reference.

| Operations | Class | Authoritative path |
|---|---|---|
| Existing summaries, transaction and transfer history, category spending, allocation remaining, statements, excess | A | 5.1 tools plus queries.ts using Activity, financeGroups, transfers, current budget periods, readCard and commitment details |
| expense, income, transfer | B | reserve → commitOnce → acknowledgeSubmission within one owner |
| edit, reverse | C | Activity validate, saveEntry, removeEntry with revision and journal |
| replace, void | C | replaceAccountTransfer, voidAccountTransfer |
| plan / budget, limit | B / C | createBudget monthly, saveAllocation or updateBudgetDefinition |
| goal, contribute / withdraw, correct | B / C | createSavingsGoal, recordSavingsContribution, adjustSaving |
| borrow, lend, collect, repay | B | prepareCommand and post with agreement version |
| emi | B | details → reviewPayment → save |
| settle, refund, statement, cardReverse | C | readCard and card submission via commitOnce |

No direct INSERT, UPDATE or DELETE in the assistant. SQL literals are fixed local reads. Original service verification, triggers, submission receipts and module histories apply. A saved reference identifies the record, agreement or adjustment, not a network transaction.
