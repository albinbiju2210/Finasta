# FINASTA personal debts and receivables

## Activation and data boundary

The normal SQLiteProvider still selects finasta.db and supports schema 6. More → Debts & Receivables explains the upgrade requirement there. Default initialization refuses a future database. A dedicated Expo process with EXPO_PUBLIC_DEBT_SANDBOX=1 selects **finasta-debt-v7-hardened-preview.db** and calls initializeDatabase(db, { personal: true }). This is a local synthetic preview. It never copies normal accounts or transactions. With a dedicated PowerShell session in the project, start it on a separate origin using

```powershell
$env:EXPO_PUBLIC_DEBT_SANDBOX = '1'
npx.cmd expo start --web --localhost --port 8113
```

Use sample data only. For native testing use a disposable Android profile and an isolated build with the same flag. Confirm the preview filename before testing. A real rollout requires separate authorization, a verified backup and restore rehearsal, Android validation, selection of the approved provider initialization path and a separately approved release. Never downgrade a migrated file by deleting its marker. Income Receipts remains a separate future schema change and cannot reuse version 7.

The earlier v7 preview was disposable. This revision uses a different preview filename and leaves the earlier sandbox untouched. There is no conversion of that experimental schema. requirePreview refuses v7 initialization on other Expo file paths before running SQL. Pathless Node test adapters are constructed only by the isolated harness. Do not distribute the sandbox as a live upgrade.

## Preflight and recovery boundary

For an existing file the personal initializer enters the preflight path directly. It does not run legacy creation or seed routines. An empty preview gets the ordinary v6 initializer first. The v6 reference in database/legacy-schema.ts captures the 79 supported SQLite definitions with whitespace normalized. Unknown definitions require review even when they might be equivalent. Migration verifies the ordered identities, foreign keys, SQLite integrity, transaction amounts, commitment links and allocations, transfer relationships, savings and overall budget snapshots. Installation and reconciliation run inside one transaction.

A future production rollout requires separate authorization. Before enabling it, capture a consistent offline SQLite backup including committed WAL content, record its checksum, restore a copy to an isolated device and compare integrity, schema, record counts and financial reports. Rehearse migration and recovery on the copy. Keep the verified original backup available. On a failure stop writes, preserve the affected file and reconcile any later entries before an authorized restore. This build has no live restore or production override.

## Schema and posting contract

The migration in src/core/database/personal.ts runs after versions 1–6 and enables no backfill. Initialization enables foreign keys on the provider, checks the version sequence, creates the ledger, checks foreign keys and writes the personal_debts_receivables_ledger marker last in one transaction. Repeat startup checks the marker, normalized schema definitions, financial relationships and foreign keys. A failed installation rolls back. No old transaction is classified by its description, date, amount or party name.

- personal_requests stores the stable submission key, normalized command, expected agreement version, effective day, audit timestamp, reason and original operation reference.
- personal_parties stores identity and name. Select an existing identity explicitly to group multiple agreements. Similar names are never merged automatically.
- personal_agreements fixes the party and side (owe or lent). personal_revisions stores due date, notes and archive state. Version advances with each accepted command.
- personal_operations stores one advance or payment split per posting, including reversals and replacements. Operation IDs combine request and role. The reversal points to one unique original. Replacement and reversal share a request. Immutable personal_component_events projects each nonzero principal or interest component, with opposite sign for a reversal.
- personal_postings exposes the account relationship and direction, the reporting direction, signed interest and descriptive label. Each operation generates one gross transactions row with a reserved identifier and deferred foreign key. Immutable triggers guard posted data, including transaction edits and links to commitments or savings.
- personal_balances derives version, latest metadata, net advance, outstanding principal and cumulative interest. Indexes support history, versions, identities and transaction lookup. No screen writes a balance.
- personal_running orders one agreement by effective day, unique expected version, then reversal before replacement. A new payment sorts after existing events on its day. The current outstanding check protects an append. When later days exist the movement trigger also checks the running minimum after inserting a backdated payment. A negative point aborts the entire statement. Reversals operate on the local correction day. JavaScript and SQLite independently check that date against the device clock. Incorrect device dates must be corrected before retrying.
- personal_balances retains first_day and first_amount even if the advance is reversed. corrected_day and the net principal describe the replacement. The timeline keeps every movement.
- personal_pending contains one unresolved confirmed command. personal_late_interest records the association of a late expense with a specific closed budget period. Neither is a balance cache.

### Read-only diagnosis

Call diagnose(db) from database/personal.ts on an initialized, quiescent isolated ledger. It returns an ok flag and the first issue on failure. It checks schema definitions, foreign keys, request versions, revision relationships, operation counts, gross amount, date, account, direction, component sums, lineage, cross-domain links, orphan movements and running principal. No financial rows are changed. A failure invalidates that provider and blocks coordinated writes. Startup reruns the checks. Reporting checks the schema version and object identity on the active connection. Full row reconciliation runs at initialization and on demand, not on every read. This addresses accidental inconsistency and is not tamper-proof authentication.

### Confirmation recovery

Confirm first persists the command, normalized identity and submission key in a separate committed write. A failed reservation cannot post. On restart open More → Debts & Receivables. A join to personal_requests and personal_operations determines the durable result. A receipt shows the original reference and amounts. View agreement acknowledges only the receipt. An uncommitted draft can be retried using its original key or explicitly discarded. The delete condition rechecks commit status. An invalid historical amount, stale version or new correction day requires review. No automatic replay occurs. A later intentional agreement can have the same amounts. Unconfirmed typing before submission is transient.

Use src/core/personal.ts. The typed Command passed to post(db, command) has a stable key and a local YYYY-MM-DD date. Reuse the same key and payload for retries. A changed payload under that key fails. Identical replay returns the same agreement ID. A new key is a new intent. Review the timeline before resubmitting after a lost session. Monetary fields are safe integer paise. paise parses decimal text directly from digits. review calculates a preview only.

| Action | Inputs and result |
| --- | --- |
| open | Side, party ID or new name, account, positive principal, zero interest, optional due date and notes. Creates agreement and movement together. |
| pay | Agreement ID and version, account, principal and interest. Either part may be zero. The sum must be positive. Full remaining principal settles the agreement. |
| edit | Agreement ID and version, due date and notes. Replaces metadata without a financial posting. |
| archive / restore | Agreement ID and version. Only settled agreements can be archived. History remains accessible. |
| reverse / replace | Agreement ID and version, original operation ID and reason. Replacement also needs account and complete corrected split. |

Active INR cash, wallet and bank accounts are eligible. Restore an archived original account before reversing. Credit balances remain unknown (NULL). Payments cannot precede opening, exceed available principal or backdate a final settlement ahead of a later live payment. Interest is manually entered. There is no accrual engine. Reverse dependent payments before correcting an advance. A reversed opening without replacement is voided. Prior amounts and dates remain in history.

## Atomicity and correction policy

database/ownership.ts installs one queue per initialized provider. statement queues standalone writes. Existing transaction callbacks occupy one queue slot through COMMIT or ROLLBACK. Internal raw statements already owned by the callback stay inside it. For new composed operations use transaction(db, async tx => ...) and pass tx to every nested service. The scoped handle cannot be used after the callback. Only the outer promise represents a durable commit. Never await another queued service using the captured root handle from its own callback. Direct raw writes outside owned callbacks are unsupported.

| Boundary | Writers |
| --- | --- |
| Single statement | Activity creation and deletion, account creation and rename, income plans and targets, budget archival, savings status, commitment metadata, standalone development fixture statements |
| Owned transactions | Activity edits, account archival and restore, transfers, budget creation, allocation edits and rollover, savings creation, editing and contributions, formal commitment payments and allocation |
| Personal | Standalone post owns one validated request insert. The UI reserves an intent separately and runs the receipt check and post under a scoped transaction. Acknowledgement is a conditional statement. |
| Startup | Provider initialization precedes mounted services. Migration DDL, marker and final checks commit together. |

The coordinator does not span independent connections. SQLite locks, unique keys, version and principal guards arbitrate competing connections. After a contention failure check the saved receipt before retrying. report-source.ts checks SQLite metadata and initialized provider identity. Unknown v7 wrappers, startup failures and missing classification views are rejected. Minimal legacy read adapters without a registry are accepted only when they contain no personal objects.

| Event | Cash | Report |
| --- | --- | --- |
| Borrow | +principal | None |
| Lend | −principal | None |
| Repay | −(principal + interest) | Interest expense |
| Collect | +(principal + interest) | Interest income |

Correct the entire operation, including for a one-component change. The original stays on its accounting day. An equal opposite movement posts on the local correction day using the original account. A replacement posts on that same correction day to the selected account. Both rows succeed or fail together. The original ID, day, request timestamp and reason remain traceable. No double reversal or reversal of a reversal is allowed. A replacement may itself be corrected.

Accounts and Activity show cash movements and splits. Home and Analytics show outstanding amounts separately. personal_report_entries keeps ordinary rows and emits only signed personal interest in its original economic direction. Existing formal EMI allocations, transfer logic, savings tracking, unknown legacy classifications and credit exclusions remain in their existing paths. Income Plans uses net received interest for actuals only. No forecast or receipt link is created. Reports and Analytics CSV can show a negative period adjustment. Interest has no assigned category and contributes to overall spending. A negative net expense is a credit to available funds with zero raw spending for remaining and rollover calculations. The existing validation of raw spending stays intact. Earlier periods retain their original events and saved snapshots. This policy applies to corrections. A newly recorded backdated payment uses its entered day.

### Closed periods and reporting

For each applicable budget, the movement trigger records interest posted after its effective period had closed. Its closed summary excludes that late entry and displays the excluded adjustment. The original snapshots and carried amount stay unchanged. The late interest counts on the local posting date for that budget, or the day after the original period ends if it was already closed through the posting day. If no saved period covers that day there is no invented budget period. The applicable later period discloses the included amount. Normal interest in an open period uses the effective date. Reversals contribute signed interest on their correction day. Financial reports and account history keep their own dates. No principal is shifted into spending.

All history looks for eligible income and reportable expense dates and extends through at least today. Principal-only movements remain in account history. Negative recorded income retains its sign and an explanation. Visual fills are bounded to 0–100%.

## User workflow and verification

Create a sample account in Accounts. Open More → Debts & Receivables, choose Money I owe or Owed to me and add a borrowing or lending. Review the gross movement, components and new balance before confirming. Use search, state filters, person totals, the 30-day reminders and recent activity. Open an agreement to edit notes or due date, record a split, settle using Full principal, correct history, archive or restore. The overview loads agreement summaries, with eight cards per page and four recent movements. History reads ten movements at a time. A very large number of agreements still requires full summary aggregation. Reminders are in-app only.

Run npm.cmd test, npx.cmd tsc --noEmit and npx.cmd expo lint. tests/personal.test.cjs uses in-memory SQLite for fresh initialization, v6 preservation, rollback and retry, missing guards, duplicate and concurrent requests, invalid postings, credit restrictions, both directions, cross-period corrections, account history, reports, CSV, budgets, EMI, transfers, savings and a 151-movement pagination case. Browser checks use the isolated provider. They cover both sides, confirmation, invalid input, settlement, archive, restore, correction, metadata, reminders, filtering, search and reload. tests/hardening.test.cjs adds chronological, ownership, migration, recovery, corrupted-ledger and reporting regressions, including a disposable on-disk SQLite file reopened through independent connections. The desktop run on 16 December 2026 passed all 134 tests with zero skips.

### Reproducible performance check

Run node --no-warnings scripts/ledger-benchmark.cjs. The synthetic fixture has 20 agreements, same-day payments, and a separate ordinary transaction history of N minus 20 rows. Bulk fixture loading bypasses triggers only in memory. Guards are restored and diagnosis must pass before timing. The table gives desktop Node SQLite milliseconds, median of five reads and one normal posting. It excludes UI, startup checks, disk durability and the Android bridge.

| Personal operations | Recent four | Page | Totals | Dashboard | Month | Post |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 0.28 | 0.35 | 0.47 | 0.97 | 4.98 | 2.21 |
| 10,000 | 0.40 | 0.89 | 3.61 | 4.26 | 47.84 | 6.40 |
| 50,000 | 0.29 | 4.09 | 20.86 | 22.59 | 244.67 | 30.46 |

At 50,000 operations the baseline recent query took 43.61 ms, dashboard 60.96 ms and month 331.99 ms. Recent activity now bounds the indexed request set before joining. Reports union eligible interest with ordinary rows to avoid materializing all personal postings. Balance aggregation, temporary sorts and history scans still exist. Baseline totals were 17.09 ms and posting was 28.24 ms, so these two measures did not improve. No independent financial cache was added.

### Android acceptance

Before release, exercise both sides on physical Android with the keyboard open, large text, hardware Back, scrolling sheets, native SQLite constraints, double submission, process interruption and cold restart. Verify balances, Activity, reports and file export after restart. A successful Metro Android bundle alone does not establish runtime readiness. Check TalkBack announcements, long names, very large rupee amounts, local midnight and time-zone changes. Test hardware Back from agreement detail, review and a locked submission. Stop the process immediately before and after commit and verify the same receipt on restart. Test rejection and discard across a correction boundary. Compare Activity, Accounts, Home, Income, Budgets and Analytics against the signed interest and gross cash amounts. Physical Android verification is pending.
