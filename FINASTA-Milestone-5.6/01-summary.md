# Milestone 5.6 outcome

The Android provider now requests a separate connection. Startup reserves the transaction queue before setup, orders overlapping initialization and blocks posting after failed initialization. The baseline shared-connection error reproduced on desktop. Repeated Android installs and restarts passed. The precise cause of the historical M5.5 incident remains unconfirmed.

The first candidate (APK 442b41fe…) is the selected build. Activity scrolling improved from 19.64% to 5.31% janky frames. Assistant changed from 15.67% to 14.56% with median trial p95 falling from 40 to 20 ms. Home worsened from 19.44% to 21.03%. The sub-10% goal remains open on Home and assistant. A second experiment clipped shadows and was rejected.

All 249 automated cases passed. Type checking, both lint paths, Hermes export, test APK and AAB passed. Motorola acceptance covered an in-place update, interrupted launch, encrypted chat recovery, a confirmed posting and encrypted backup restoration in a separate large test database. No production migration, signing or release approval.

See reports 02–04 for baseline and startup, 05–06 for device measurements, 07–08 for checks and reconciliation, and 09–10 for limitations and delivery.
