# Financial intent safety

| Audit case | Cause | Current behavior | Evidence |
|---|---|---|---|
| H1. I repaid 210 including interest to Maya | The presence of interest set the entire payment as interest | Mixed payments ask for a positive component below the total, then require the posting account. Replacing the total clears the old split. Ordinary repayments still allow zero interest | safety54 H1 passed. ₹500 opening, ₹210 paid including ₹30 supplied by the user, ₹180 principal, ₹320 remaining, ₹30 spending. Unknown or invalid responses did not post |
| H2. I paid 200 for a credit card purchase | Paid plus card selected settlement | Explicit purchase routes through Add expense with only credit accounts eligible. Bill payment and refund retain the card service and specific confirmation. Ambiguous requests require restating the type | safety54 H2 passed. ₹500 opening became ₹700 after purchase, ₹500 after ₹200 payment, ₹480 after ₹20 refund. Spending ₹180 |
| H3. Actually 350 | Failed patch left ₹50 executable | A fresh preview replaces the original. A failed correction discards a complete review | safety54 H3 passed. ₹350 posted once |
| H4. Show my transactions last month | Generic rows and category totals ignored the selected month | Shared range and bounded listing | safety54 H4 and calendar tests passed |
| H5. Spent $300 on food or Spent 10 dollars on food | Numeric substring extraction left the currency in the description | Symbol and common foreign-unit screening before extraction and on follow-up. Restate in INR. No conversion | safety54 H5 passed. INR 1,200.05 became 120005 paise |

The assistant still uses a finite English grammar. Review transaction kind, exact account, date and breakdown before confirmation. Explicit foreign markers outside the recognized vocabulary and unfamiliar paraphrases remain a language coverage risk. No conversion, exchange-rate or cloud feature was added.
