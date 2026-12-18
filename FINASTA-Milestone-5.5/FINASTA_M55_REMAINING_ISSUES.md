# Remaining issues

1. The immediate post-update nested transaction error is unresolved despite successful later cold launches. The phone also missed both mixed performance targets. Assistant scrolling had more missed deadlines even with lower p95. See ANDROID_PERFORMANCE. Check RenderThread traces, fast-fling blank cells on large histories and thermal stability before release.
2. At 50,000 movements, loading Activity still took around 590 ms on desktop. Drill-down and some other timings regressed. Free-text selection, large reports and long histories still need profiling.
3. Password loss prevents reopening encrypted history. Earlier plaintext remains until explicitly protected or erased. Concurrent web tabs, interrupted file writes, OS copies, background visibility and JS memory clearing have limitations. Erasing chats can succeed before a financial restore fails. If deletion reports failure, retry it. Retention stops in that screen.
4. Language rules cover tested inputs. Ambiguous shorthand may require restatement. Screen the displayed action, amount, account and split. This is not a general currency detector or a guarantee for arbitrary prose.
5. Acceptance signing is disposable. Production signing, distribution, release and use of real records remain outside this milestone.
