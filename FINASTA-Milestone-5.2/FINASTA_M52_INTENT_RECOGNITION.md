# Local grammar

Use one instruction per turn. Examples include “Spent 300 on fuel”, “Add 1,500 salary received”, “Show my last five transactions”, “Find fuel”, “Change yesterday’s fuel expense to 350”, “Transfer 200 from Bank to Cash”, “Create monthly budget Home 10000”, “Set my food budget to 4000 this month”, “Add 500 to emergency savings”, “I paid 525 for my Bike EMI”, “I borrowed 5000”, “Sarath returned 255”, “Record card statement” and “Reverse card purchase”.

Amounts accept ₹, INR or Rs, comma grouping and up to two decimals via the transaction parser. Dates accept today, yesterday and ISO dates. New postings use today's date unless stated. An edit preserves the old date until changed. Report presets affect summary questions. “How much did I spend on food this month?” can supply the category for “Add another 200”. The new expense requires separate confirmation.

Use “Make it 450 and use Cash”, “Actually make that 350”, “No, it was yesterday” or a field prefix such as note:, method:, date: or interest:. The assistant asks for missing names, accounts, categories, original records and splits. Some common typing errors are recognized. Unsupported and compound language is deliberately limited. Review names and dates in the preview before confirming.
