# FINASTA 5.4 architecture

Started on clean main at a17e85808799d7dac7762c68aad8cab4b4a3f9d0. Local main, origin/main and the live remote agreed. Preceding checkpoints d558433 (5.2) and 90a51a0 (5.1). The independent 5.3 audit supplied the five mandatory reproductions.

The existing 23 keys and service boundaries remain. commands.ts filters currency and distinguishes credit purchase, refund, settlement and mixed personal payment. session.ts owns a single five-minute draft, clarification, versioned review and confirmation. operations.ts resolves the required records, constructs previews and invokes the original typed services. Financial state stays in SQLite. No schema, migration, loan, EMI, snapshot, rollover, transfer or reporting-view changes.

report-range.ts supplies the date range used by session, analysis, listing and queries. listing.ts bounds read results in SQL. Untyped movement listings include gross Activity movements. Income and expense filters read economic entries and the shared expense expression. Ordinary create validation only needs active accounts and categories, so it no longer materializes every Activity row. Existing edit and reversal paths still require Activity context.

The restore UI now removes optional stored conversations before replacing a ledger. History storage and backup encryption remain separate. The assistant route and Home hierarchy are unchanged.

## Tooling

The ignored checkout declaration predated /assistant. The earlier scratch workspace omitted the generated file entirely. npm run typecheck now resolves the installed SDK's own CLI and typed-router generator, generates .expo/types/router.d.ts from src/app, checks for the assistant route and runs tsc --noEmit. The generated file stays ignored. No type bypasses, package installations or runtime dependencies. Recheck CLI module resolution on an Expo SDK upgrade.
