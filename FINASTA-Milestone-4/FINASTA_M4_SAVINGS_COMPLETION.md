# Tracking-only savings

Existing goal creation, target/date/description edits, lifecycle, icon and progress remain. Open Savings → Details → Withdraw, or choose Correct or reverse beside a live movement. Review the amount, date, note and projected savings before confirmation. Older versions stay in history. A completed goal reopens if its balance falls below target. Restore archived goals first. Cancelled goals and externally linked historic contributions are protected.

src/core/savings-goals.ts keeps original contributions and signed adjustment deltas. The latest movement version determines the daily timeline. Reject an overdrawn day, changed baseline, consumed request or unsupported amount. Same-day ordering is net by day. Home, Savings and Analytics read net tracking totals. No transaction, transfer or account movement. src/components/savings-sheet.tsx pages displayed history in groups of eight. The selected goal’s full history is loaded for chronology validation.
