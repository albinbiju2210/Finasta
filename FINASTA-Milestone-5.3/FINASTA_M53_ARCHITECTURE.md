# Offline assistant architecture
Baseline main d5584332606b1d4e1e235cc0e8b96116ec9c590e follows 90a51a018ce8eef8a245a365842bbb6526012dd5. No dependency, schema, migration, production profile or accounting changes.

The existing assistant route sends typed requests to createSession.input. session.ts owns the one live draft, review nonce and transient context. commands.ts and language.ts normalize English locally. Recognized summaries continue through the bounded registry. analysis.ts adds read-only report queries under session verification. operations.ts prepares typed proposals, checks the current service state again and calls the existing module on confirmation. SQL parameters carry user values. No generated SQL or assistant ledger writes.

The UI reducer holds five threads of ten turns. history.ts projects display snapshots for optional device persistence. The native and web chat-store adapters have no financial connection. Stored history has no execution interface. No provider, analytics transmission, microphone or background worker was introduced.
