# Android acceptance • Milestone 5.4

Physical Motorola edge 70, Android 17, USB ADB. Fresh standalone local.finasta.f54 version code 2, FINASTA AI 5.4 TEST, isolated finasta-f54-test.db. Release build with a disposable acceptance signer. APK signature and installed APK hash matched. The AAB verified with jarsigner, but only the APK ran. Neither JS bundle contained the production filename. No database or signing files packaged. The APK lacked Internet and microphone permissions.

- APK SHA256 8AFF624C77C9A18C4D63883A0976FDCF84218AF2D7428ADE0BA9F3FCAF572879
- AAB SHA256 F9063777A674F64B5302CF48A5AF535ED61047D182D3D1089DE46C567FA62207

## Native evidence

1. Fresh Home showed ₹0. Enabled retention, asked “Spent 10 dollars on food”. The assistant requested rupees. No save.
2. Checked the known encrypted Core4Test.json synthetic fixture by SHA256, previewed M4Test v8, three accounts, three transactions and zero transfers. Approved replacement in this isolated package. Restore complete. After force stop and launch Home showed ₹1,465. Assistant started empty. Enabled retention again.
3. “Show my transactions last month” returned 2026-11-01 through 2026-11-30 with no matches despite December activity.
4. Reviewed and confirmed ₹500 from Maya in A. The ₹210 mixed repayment required an interest answer. Entered ₹30 and A. The review showed ₹180 principal plus ₹30 interest. Confirmed and saw Saved.
5. Changed a ₹50 Food expense in A to ₹350 with “Actually 350”. Saved once. Repeated Confirm found no complete proposal. The ₹200 card purchase asked which credit card under Add expense. Left unsaved.
6. Cold launch reconciled ₹1,465 + ₹500 − ₹210 − ₹350 = ₹1,405 available. Home showed principal owed ₹320, income ₹2,000, expenses ₹400 (₹20 opening activity + ₹30 interest + ₹350 Food), net ₹1,600. C remained unknown.

## Responsiveness

am start -W TotalTime was 1,571 ms on first launch and 772 and 790 ms on cold restarts. Two taps from Home through More including UIAutomator dumps took 9.52 and 9.78 seconds. These include host round trips and accessibility idle waits. No isolated tap latency inference. During the post-restore workflow dumpsys gfxinfo reported 406 janky frames out of 1,605 (25.30%), p90 48 ms and p95 65 ms. PSS 196,452 KiB, RSS 303,624 KiB. This is one instrumented workflow including keyboard and scrolling. Frame pacing remains a concern. No evidence of a sustained memory trend from one sample.

## Retention and restart

After restarting, the saved preview was marked inactive. Confirm returned no complete proposal. Turning off retention and re-enabling it showed an empty chat. Turned retention off again and verified the empty conversation after another cold launch (915 ms). Full accounting and 23-action coverage are desktop results. Physical testing covered the scenarios above.
