# Milestone 5.4 handoff

Baseline main at a17e85808799d7dac7762c68aad8cab4b4a3f9d0. Find the delivery commit with git log -1 --format=%H -- FINASTA-Milestone-5.4. Verify remote main separately at delivery.

All five reported reproductions have regression coverage in tests/safety54.test.cjs. Mixed repayment requires a split. Card intent distinguishes purchase, settlement and refund. Corrections replace or invalidate approval. Historical queries share date boundaries. Recognized foreign amounts require restatement in INR. The 23 action registrations, five-minute limit, financial services, schema and loan calculations remain intact.

Read FINASTA_M54_TEST_REPORT.md for the guarded 239-test run and route generation checks. FINASTA_M54_PERFORMANCE.md records paired measurements. FINASTA_M54_ANDROID_ACCEPTANCE.md gives native results, hashes and limitations. See FINASTA_M54_REMAINING_ISSUES.md before release decisions.

Local test artifacts under C:/Projects/F54/android/app/build/outputs are apk/release/app-release.apk and bundle/release/app-release.aab. These are isolated acceptance builds only. Do not distribute or use with real data. Production signing remains pending. No schema rollback is required for this change. Deleted chats cannot be recovered through a code rollback.
