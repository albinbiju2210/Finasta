# Approved reads

All calls take a validated inclusive Period. Results maps Tool names to inferred reader return types. No prompt is interpolated into SQL. No arbitrary date field, SQL argument, connection or statement method in Registry.

| Tool | Source and output |
|---|---|
| flow | financial-analytics.financeGroups and report-source.signedTotal. Reportable income, expenses, net, five largest net spending categories. |
| accounts | account-balances.getAccountBalances and getAvailableBalancePaise. Separate assets and card liabilities via existing card replay. Archived balances retained. |
| budgets | Five newest active budgets left joined to existing periods covering today. budget-workflows.getBudgetPeriodSummary supplies spending and remaining after rollover. Missing period stays null. |
| savings | savings-goals.savingsHighlights, up to five active or paused goals. Tracking only. |
| loans | financial-analytics.getLoanAnalyticsSummary. Current principal or unknown, lifetime EMI interest. |
| personal | personal.totals for owed and lent outstanding principal, separately from loans. |
| upcoming | Fixed financial_commitments selection for five earliest active next dates from today through day 29 inclusive, returning type, name, scheduled amount and date. |

Reject unrecognized and inherited property names. Only trusted application code receives the scoped reader. A new tool requires a reviewed read adapter, data minimization, UI evidence and query_only test coverage.
