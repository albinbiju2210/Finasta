# Glass comparison

The screens directory contains fresh Chrome 159 captures at 420 × 934 with a synthetic v8 ledger and prior Motorola captures scaled to the same pixel dimensions. Prefixes distinguish provenance. Home, Accounts, Activity, Budgets, Savings, Commitments, card details and Settings have pairs. Transaction details has a web capture only. No post-change Android screenshot was obtained. The app requests light appearance only.

Home shows the same available balance of −₹586.01 and card due ₹75. The median grayscale value across x=30..389, y=200..339 of the earlier Android balance surface is 122/255 versus 247/255 on web. This is a descriptive pixel comparison, not a contrast conformance test.

src/components/liquid.tsx renders the shared native film over an Expo BlurTargetView. Its middle gradient stop used transparent black between white stops. Android native gradient interpolation can introduce a dark cast. Light blur tint, white layer colors and low-opacity edge shadows do not specify a solid gray fill. The web version uses separate CSS backdrop filtering, reflections and masks. Changed the Android film midpoint only to very low alpha white, retaining the existing glass blur, specular edges, shadows and theme. No web style change. This addresses a plausible contributor. It does not establish the exact renderer cause.

Retest under matched brightness and font scale. Compare old and new Home patches and inspect each pair for clipping and readability. If still dark, isolate the Android blur target, gradient, inset shadow and outside shadow individually in a synthetic build before further changes. No simulated Android renders are presented as device evidence.
