# FINASTA --- Database Test Report

**Project:** FINASTA\
**Workstream:** Day 4 --- Extensible Budget Architecture & Database
Hardening\
**Status:** Passed (based on the successful test run shown in the
development session)\
**Environment:** Expo + React Native + SQLite\
**Database test route:** `/database-test`

------------------------------------------------------------------------

## 1. Schema verification

-   [x] All 15 budget and finance-support tables were created.
-   [x] Default categories were present (10 categories reported).
-   [x] Schema migration table was created.
-   [x] Initial migration record was present: version `1`, name
    `initial_finasta_schema`.
-   [x] Migration version 1 was verified as unique.

### Tables verified

1.  `budgets`
2.  `budget_allocations`
3.  `budget_periods`
4.  `budget_period_allocations`
5.  `budget_rules`
6.  `rule_execution_logs`
7.  `financial_commitments`
8.  `commitment_payments`
9.  `income_plans`
10. `income_targets`
11. `savings_goals`
12. `savings_contributions`
13. `app_settings`
14. `financial_preferences`
15. `change_logs`

------------------------------------------------------------------------

## 2. Database integrity tests

The following tests were reported as passing in the browser console:

-   [x] Negative budget allocation limit rejected.
-   [x] Duplicate transaction-to-commitment payment link rejected.
-   [x] Mismatched commitment payment amount rejected.
-   [x] Cross-budget parent allocation rejected.
-   [x] Self-parent allocation rejected.
-   [x] Cross-budget parent update rejected.
-   [x] Negative historical allocation limit update rejected.
-   [x] Self-parent allocation update rejected.
-   [x] Negative allocation limit update rejected.
-   [x] Deleting a parent allocation cascaded to its child allocation.
-   [x] Deleting a budget cascaded to its allocations.
-   [x] SQLite foreign-key check returned no errors.
-   [x] SQLite `PRAGMA integrity_check` returned `ok`.

------------------------------------------------------------------------

## 3. Basic database operation test

-   [x] Default categories were queried successfully.
-   [x] A temporary cash account was inserted.
-   [x] The temporary account was read back successfully.
-   [x] The reported test balance was ₹123.45.
-   [x] The temporary test account was removed during cleanup.

------------------------------------------------------------------------

## 4. Result

**Result: PASS**

The successful run showed all 15 budget-related tables, a valid initial
schema migration record, successful integrity rejection tests, clean
foreign-key validation, and a healthy SQLite integrity check.

This report records the tests visible in the development session. It
does not certify untested application workflows or production readiness.

------------------------------------------------------------------------

## 5. Development notes

-   Keep database tests separate from normal user-facing screens.
-   Keep test records temporary and clean them up even when a test
    fails.
-   Record future migration versions as the schema evolves.
-   Re-run the database test suite after schema or trigger changes.
-   Before release, add tests for real user workflows, transaction edge
    cases, backup/restore, and migration from older database versions.

------------------------------------------------------------------------

**Last updated:** 8 December 2026
