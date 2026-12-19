# Assistant rendering

src/app/assistant.tsx uses plain Text and structured cards. No Markdown engine or streaming token loop was found. The composer owns keystrokes, earlier turns expand on demand, Android clips offscreen children and src/intelligence/conversation.ts retains ten turns per thread. A different list implementation would complicate the keyboard and proposal controls without evidence of a JS bottleneck. Only the scene opts into the local material. The controls, encryption and history logic are unchanged.

Before and after, the same keyboard query asked for last month's transactions. Median assistant draw submission fell from 5.65 to 2.02 ms. Scroll p95 fell from 20 to 13 ms. Query-window p95 went from 48 to 17 ms. Two taps plus accessibility dumps took 9284 and 9723 ms. Those totals include automation waits and do not establish user-perceived latency. A three-trial scroll sample cannot establish a universal frame rate.

tests/render57.test.cjs renders the actual component with mocked hosts. It checks native blur selection, content separation and fallback routing. It cannot measure pixels or Android frame times.

The post-reinstall short scroll was 7/422 (1.66%), p95 12 ms. Nine additional questions filled a ten-turn temporary chat. Assistant responses included account summaries, savings, loans, personal debts, empty historical activity, and requests for INR restatement on both dollars and bucks. Expanding earlier turns then scrolling yielded 1/572 (0.17%) with median p95 9 ms. PSS 204978 KiB. Relaunch showed unchanged F55 figures.

On the restored F57 ledger, the harness enabled encrypted history and submitted Show my transactions. A swipe began roughly 60 ms after the send tap plus input dispatch. The response displayed the five most recent matches from the 1,000-entry ledger. The combined transition sample recorded 2/84 misses, p95 16 ms. This does not timestamp SQL completion. A cold restart, locked state, unlock and retrieval of the saved question succeeded. Turning off this disposable history and restarting retained the financial totals.
