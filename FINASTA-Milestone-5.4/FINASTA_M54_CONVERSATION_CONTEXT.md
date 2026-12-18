# Conversation context

The prior session discarded useful report context on unsupported follow-ups and only supported a narrow correction grammar. session.ts now scopes read topics to the selected window, day and bounded lifetime. Category ID, range and recent listing can support “Show the previous month” and “Show me the transactions”. A single listed result can support “Change the amount”, followed by the replacement value. Multiple matches never supply an implicit edit target.

A supported recent expense can provide account, category and description for “another one”. An unrelated unsupported question preserves the read topic but drops implicit write targets and account/merchant shortcuts. Changing the period clears active context. Period changes and chat switching are disabled during a pending review. A new command needs its own approval.

H4 tested a February drill-down after an unsupported question, then selected the one Diner record and reviewed an edit without saving it. H3 covered successive amount, date, account and category changes. Existing tests cover expiry, switching, reset and payment ambiguity.

Only display history is optional and persistent. Drafts and working references are temporary. A restored preview is explicitly inactive. This assistant does not resolve arbitrary pronouns, combine multiple instructions or infer a payment split from past conversations.
