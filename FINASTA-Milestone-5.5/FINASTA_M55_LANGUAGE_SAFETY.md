# Language and currency safety

5.4 removed “bucks” during normalization and a test expected that behavior. The new rule treats it as ambiguous. The earlier positive test now uses rupees and additionally checks rejection of bucks. No exchange rates or new currencies were added.

The parser checks foreign markers before digit extraction, screens adjacent words after number normalization, and refuses unfamiliar financial expressions and conflicting actions. Recognized unsupported currency in a correction uses the existing review invalidation path. Unsupported wording requests an explicit movement and INR amount.

- Positive cases include ₹300, Rs. 300, INR 300 and 300 rupees. Each maps to 30000 integer paise.
- Negative cases include dollars, euros and pounds with symbols and names, bucks, quid, unknown units, codes before and after the number, paise as a unit and foreign corrections.
- Terminology cases include informal loans, ambiguous principal and finance charges, card payments, chargebacks, transfers and savings. Supported operations retain the existing confirmation flow.
- Five 5.4 cases cover mixed interest, purchase versus settlement, correction, month boundaries and foreign currency. The 23 existing action registrations are unchanged.

The parser is finite. Unusual expressions can require restatement, including category-first shorthand. Use “Spent ₹300 on food” or specify the account and posting type. Unknown language elsewhere in free text and homonyms cannot be exhaustively classified. No claim of universal natural-language understanding.
