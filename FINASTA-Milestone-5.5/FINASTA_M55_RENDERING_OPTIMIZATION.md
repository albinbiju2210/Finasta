# Rendering investigation

The previous controlled text field kept draft state in AssistantScreen. Every input change could revisit answers, choices, overview cards and decorative lenses. In tests/render55.test.cjs, a React DOM root uses the real screen with mock native components, an empty session and two summary questions. Each character in “Spent 300 on food using Cash” was flushed separately. The same probe ran against the clean 5.4 checkout and the isolated work copy.

| Instrumented calls | 5.4 | 5.5 |
|---|---:|---:|
| GlassScreen | 28 | 1 |
| Editor | 28 | 28 |
| GlassChoice | 252 | 9 |

Composer keeps the full value and only propagates changes to whether a draft exists. Confirmation also checks the latest input ref. Earlier turns remain collapsed by default. The native tree, style and Reanimated selection motion stay intact. The screen uses React state boundaries without adding memo wrappers. The host probe excludes the Expo compiler, native layout, drawing, animation and input-method work.

## Other changes

- A 500-iteration desktop time-and-integer formatting loop took 110.38 ms with per-call locale options and 2.45 ms with reused Intl formatters. Home and account figures reuse number formatting. Answers reuse time formatting. Home computes relative dates once per refresh and stops starting additional dashboard queries after losing focus.
- Activity defers search work, flags the pending filter, suppresses stale row opening, and uses a seven-viewport SectionList window and batches of six. The React Native default window was previously used. Smaller windows can expose blanks on very fast flings. Activity skips unneeded search strings, repeated day map updates and sorting when no additional card effects exist.
- The static Android dot field requests a hardware texture. Real blur, films, gradient, typography, soft shadows, rounded shapes and live controls remain. A full-screen texture costs GPU memory. Verify with device traces, especially when retaining tabs. The web canvas and iOS accessibility behavior have separate implementations.
- SQLite reads remain asynchronous on the application path. Some result mapping and filtering are synchronous JS. Full summaries and unkeyed searches can still be expensive. No claim that the GPU or JS thread alone caused the previous device jank.
