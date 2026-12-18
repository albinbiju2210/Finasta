# Milestone 5.5 architecture

Baseline main and live origin/main matched 5c734bdec80581514774ed4246548ea705715a4e with an empty index and worktree. M5.4 measured 25.30% jank, retained optional plaintext history and recognized only a finite currency vocabulary.

## Boundaries

- AssistantScreen owns the volatile session, proposal and storage state. Composer owns keystrokes. The engine continues to validate proposals before execution. All 23 actions, five-minute expiry and transactional services remain in place.
- protected-chats.ts reuses backup-security.ts with a chat-specific marker inside the authenticated content. The financial backup format and database are unchanged. Existing history.ts limits recovery to display snapshots.
- commands.ts and session.ts reject suspect amount and action language before drafting. A failed correction cannot authorize an earlier amount.
- Activity still computes full filtered totals. The optional ordinaryId path narrows keyed assistant edits and reversals only. Existing classification, revision, ownership and closed-period checks remain active.
- No schema, loan formula, EMI, credit accounting, historical classification, signing identity for production or release configuration changes.

Read the performance, scalability and device reports separately. Node SQLite fixtures and host React measurements cannot certify native frame delivery.
