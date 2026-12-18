# FINASTA AI foundation

Baseline main 7486d2a90eb680a9f16dac12f604e232311b3381. Reviewed the Milestone 1 audits, release audits and Milestone 4 handoff. The former dashboard loader advances budgets and is unsuitable for an observer. No financial service changed.

- src/app/(tabs)/(more)/explore.tsx links to src/app/assistant.tsx via Expo Router. No new tab.
- src/intelligence/assistant.ts binds a local Assistant to the initialized provider at the screen boundary. It validates the question and window, obtains the local day and executes one bounded request.
- context.ts recognizes supported phrases, selects tools and assembles typed Context. period.ts handles date windows.
- registry.ts owns all SQLite access through existing services and two fixed selections. The engine sees a frozen read capability with a limited lifetime.
- insights.ts generates structured evidence and validates the result. The screen alone formats INR.
- conversation.ts manages session threads. CloudProvider is a disconnected optional intent interface. No network client or dependency.

The assistant is optional. An error is displayed locally. No assistant work on application startup or in posting paths. Schema v8 unchanged. No new tables, migration, permissions or recovery format.
