# Income plans

Open Income plans → View details for saved estimates, linked income in the selected receipt-date window and eligible unlinked ordinary income. Explicitly confirm each receipt or unlink it before editing the source transaction. Each whole receipt belongs to at most one plan. Multiple partial receipts are supported. No split across plans or inference from transaction descriptions. A link only associates a source and does not create income. Only income with a new ordinary creation record is selectable. Earlier legacy, personal ledger and credit receipts are excluded.

Edits, pause, resume, archive, restore and completion from IncomeSheet call revisePlan. Prior terms apply through yesterday and new terms from today. Preserve the original recurrence anchor across revisions. No reconstruction of changes made before this milestone. Portfolio reports still include all reportable income, including unlinked amounts. A plan-level receipt is not a guarantee that a particular installment was paid.

Files include core/plan-revisions.ts and income-reporting.ts, components/income-model.ts, income-sheet.tsx, analytics-ui.tsx and app/income.tsx under src. Future callers must use revisePlan for user changes. The original low-level mutators alone do not snapshot terms.
