# Limits and interpretation

- One Motorola Edge 70 on Android 17 was measured. Results depend on refresh and thermal scheduling. Zero observed misses is a finite sample. No general claim about every phone, GPU or accessibility configuration.
- Primary acceptance covers scrolling. Navigation p95 was 19 ms at baseline, 20 ms on the first selected run and 25 ms on repeat. Transition tails can exceed scrolling percentiles. The larger Activity load probe had p99 109 ms. Further profiling should distinguish first layout from query and navigation costs.
- The three selected Android scenes blur a local copy of their static dot pattern. Its phase is fixed within the glass. It would not substitute for sampling arbitrary moving imagery. Other scenes keep live backdrop sampling. Oversized elements avoid explicit texture caching. Test glass appearance and memory again on lower-end and tablet devices, with enlarged text and TalkBack.
- Logs and repeated trials reduce uncertainty but cannot prove permanent absence of a startup race. No historical M5.5 stack, exact SQL instruction at the handset interruption, or Play-distributed update was available. Failures at known SQL boundaries were simulated on desktop.
- Only synthetic data and test signing were used. Production release approval and production migration remain out of scope.
