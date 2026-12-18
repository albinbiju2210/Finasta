# Confirmation lifecycle

A review has a random SQLite-generated identifier, original local day and start time, field values and a stamp of the prepared state. A change runs preparation again with another identifier. The original five-minute deadline remains. A stale button ID cannot act on a replacement. Cancellation, reset, expiry, clock rollback and day changes prevent execution.

H3 previously preserved the old confirm action after an unsupported correction. Now a refused correction discards a complete review. An incomplete clarification has no executable stamp. The response tells the user how to proceed. Generic Confirm on a sensitive action prompts for its specific wording. A mismatched extended confirmation cannot authorize the earlier review.

Execution clears the slot, verifies the v8 report source, prepares again in the owned transaction and compares state and generation before calling the owning service. Concurrent sends are locked. Existing reserve, commitOnce and acknowledgment paths remain for entries, transfers and cards. No speculative success is shown. A successful reply contains its record or operation reference. An uncertain failure tells the user to check the owning screen.

Regression evidence includes H3, successive field changes, stale ID, duplicate confirm, reset before execution, query-only write failure, renamed account, cancellation and five-minute expiry. A restart does not replay a command. After a lost response check the ledger before issuing a new instruction. A separately created and explicitly confirmed repeat is still a distinct operation. There is no durable chat outbox or end-to-end exactly-once guarantee across newly issued commands.
