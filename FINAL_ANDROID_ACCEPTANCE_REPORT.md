# FINASTA final Android acceptance · 17 December 2026

**CONDITIONALLY ACCEPTED** for synthetic Android testing. The tested financial movements reconcile. An Expo Go warm launch failed once and additional test-file lint is outstanding. No authority to activate v7 or release.

## Build and isolation

Motorola Edge 70, Android 17, Expo Go 58.0.5, SDK 58 Hermes via localhost USB 8166. Source from working tree at 40f636c8583f0d6388e6f561e32e2bc4107524c6 including pending changes. C:/Projects/Finasta-M6-757a012d uses its own slug finasta-m6-757a012d and test entry point. Shared Expo Go sandbox, no separate installed package. Final launcher pin e2f3f8f1dd97e55204d179b96f91405f15620d7e1f3d0d28ca8975257f6b29e7. Migration preceded the last keyboard centering adjustment. Final cold launches and operations used the updated build.

[Local evidence directory](file:///C:/Users/User/OneDrive/Documents/ChatGPT/albinbiju/M6-757a012d/) contains the screenshots and logs named below. No prior Android result counted.

Native main /data/data/host.exp.exponent/files/SQLite/finasta-m6-757a012d-test.db. Only this filename and finasta-m6-757a012d-backup.db and finasta-m6-757a012d-restore.db were allowed and found as database literals in the isolated Hermes export. src/core/database/m4-identity.ts checks Expo path and PRAGMA database_list, rejects attachments and unexpected files. Synthetic marker and TEST banner required. No production launch or real database access.

## Device results

| Check and expectation | Observation | Result and evidence |
|---|---|---|
| Open directly from existing Expo session | Cannot find native module ExpoSQLite. Root cause unconfirmed. Force-stop and cold start recovered without clearing data. | FAIL fresh_identity.png |
| Cold launch and explicit upgrade preserve v6 | Verified test path, v6 then v7 with legacy row comparison, four accounts, six transactions and zero personal operations | PASS retry_cold_start.png, initial.png |
| Transfers must reveal digits automatically | Earlier adjustment still clipped digits. Final form showed 12.34 above numeric keyboard. Back dismissed it, scrolling reached submit, missing description rejected, reopen reset form | PASS entry.png, keyboard_retest.png, dismissal.png, invalid.png, reopen6.png |
| Internet disabled, submit once, navigate, restart | No active default network on four checks. Two transfers total, Accounts and Home loaded. Cold process 31642 → 434 retained balances. USB Metro still connected. Both radios restored | PASS radios.txt, offline_transfer_and_cold_restart.png |
| Inspect late EMI and preserve original due day | Second installment due 2020-02-29, ₹510 less ₹12 applied. Paid 2026-12-17. Both dates visible in history | PASS tabs6.png, loanreview.png, schedule6.png |
| Close once without additional interest | ₹498 principal, zero interest, two installments covered, no next date. Original ₹525 payment and ₹12 allocation retained | PASS confirmpayment.png, paid6.png, paid_history.png |
| Flat and reducing balance schedules close | Startup checks ₹100,000 over 12 months at 8%, total ₹108,000 flat and ₹104,386.11 reducing. Flat paid through UI, reducing checked by code | PASS src/m4.ts, finalcold6.png |
| Ten modules open and report consistent figures | Home, Accounts, Transfers, Activity, Budgets, Commitments, Analytics, Savings, Debts, Income Plans loaded. Back and edge gesture returned to More | PASS keyboard_retest.png, tabs6.png, after_emi.png, other_screens.png |
| Background and restart preserve state | Transfers resumed in process 434. Final cold process 5270 retained seven transactions, only one new EMI and unchanged allocation | PASS resumed6.png, finalcold6.png |
| Native backup and separate restore agree | Restored v7 reopened and reconciled. verifyCopies checks identity, diagnostics including FK and integrity, table contents, balances and reopened totals and pending state | PASS backup_verified.png, src/m4.ts |

## Money reconciliation

Integer paise throughout, shown in rupees. No manual repair.

| Android measure | v7 before | After transfer | After EMI and restart |
|---|---:|---:|---:|
| Cash | 2,450 | 2,462.34 | 2,462.34 |
| Acceptance Bank | 10,000 | 9,987.66 | 9,489.66 |
| Bank | 13,975 | 13,975 | 13,975 |
| Credit | Unknown | Unknown | Unknown |
| Available | 26,425 | 26,425 | 25,927 |
| Transfer total | 500 | 512.34 | 512.34 |
| Transactions | 6 | 6 | 7 |
| EMI principal remaining | 498 | 498 | 0 |

₹1,023 paid = ₹1,000 principal + ₹20 interest + ₹3 unapplied. The later ₹12 allocation used ₹10 for interest and ₹2 for principal from the original ₹15 excess. No second cash movement. Activity displays the ₹498 debit as Expense but excludes principal from aggregate spending. All-date income ₹5,300 and expense ₹370 give ₹4,930 net before and after payment. December income ₹5,000 and expense ₹250 give ₹4,750. Legacy rows remain as recorded. Budget ₹1,000 less ₹250, savings ₹400 of ₹2,000 and planned income ₹5,000. No personal agreements added on phone.

## Fixes and supporting checks

Transfers previously had no reliable focused-field reveal when Android resized or obscured the scroll viewport. src/app/transfers.tsx measures the field and viewport on Android. src/components/keyboard-visibility.ts centers a covered field using the visible space. Three regression tests include heights 400–820, overlay and resize. Only one physical display tested.

src/core/emi-dates.ts shares the existing calendar rule. Payment review and posting reject pre-start payments and nonadvancing overrides. Linked transaction edits cannot bypass start validation. Manual allocation now advances a covered installment and clears the final date. Partial payments retain the due date. No historical rewrite, formula or allocation priority change. Jan 31 → Feb 29 → Mar 29 follows clamping from the previous due date. No inferred month-end anchor or invented custom recurrence. Early, late, missed, partial, calendar and local-date boundaries primarily covered on desktop.

- PASS regression-final.log 159/159 with zero skips, up from 153 at intake and 139 previously reported. migration.log 4/4. trial2.log interrupted migration rolled back to exact v6 then retry and duplicate protection. schedule.log historical rollover ₹900 and ₹1,800 survived backup, restore and migration.
- PASS financial.log 12/12 separate desktop SQLite scenarios. Probe ₹10,000 → ₹13,460, cash ₹2,450 → ₹2,950. Borrow ₹5,000, repay ₹2,000 and ₹1,000 plus ₹100 interest. Lend ₹3,000, collect ₹1,000 and ₹500 plus ₹60 interest. Transfer ₹500. Reverse mixed repayment and prior principal payment, replace opening with ₹5,500, confirm ₹100 twice with one debit. Two invalid payments rejected. Final owed ₹5,400, receivable ₹1,500, formal principal ₹498, monthly income ₹5,060 less ₹250 = ₹4,810. draft.log restored retry once effective. offline.log zero JS network attempts. These are independent fixtures.
- PASS both TypeScript checks and Android Hermes exports, Expo lint, ESLint src and git diff --check. FAIL expanded ESLint src tests with pre-existing __dirname no-undef in tests/unified-database.test.cjs:109 and unused variables in budget-allocations.test.cjs:27 and personal.test.cjs:5. No tests suppressed.

## Cleanup and limits

Dedicated ADB 5056 showed one authorized device, no forward and one reverse tcp:8166. Removed that rule, verified empty, stopped dedicated server and Metro. No 5056/8166 listener or ngrok process observed afterward. No shared ADB termination. Kept all fixtures, exports and evidence. No standalone APK, second device, or production data tested. Initial Git status and diff retained in initial.txt and initial.diff, final status in final.txt. No staging or commit.
