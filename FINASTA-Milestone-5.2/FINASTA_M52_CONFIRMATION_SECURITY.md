# Permission and pending state

Class A reads return immediately. A class B operation accepts Confirm. Class C needs the displayed action-specific confirmation such as Confirm reverse transaction. A proposal card sends the exact proposal ID. Questions and editable fields are separate from authorization. The UI disables confirmation while unsent edits are present.

One pending proposal per session. A 128-bit SQLite random identifier is refreshed when the draft changes. The original instruction, initial creation time, local date, normalized fields, missing field or review stamp live in memory. Five minutes from creation, a date change, cancellation, screen exit or restart invalidate the proposal. No background executor. Confirmed operations already handed to a service may finish after leaving.

The engine rejects concurrent sends, consumes pending state before execution and recomputes the proposal under ownership inside the database transaction. It checks the review stamp, live session generation and expiry again before invoking the service. Pending manual submission slots are protected. After a failure or interruption inspect Activity or the relevant module before issuing a fresh instruction. A repeated confirm has nothing to execute. A separately created and confirmed proposal is a new request.

Cloud remains disabled. No conversation persistence, keys, telemetry or remote calls. Chat history may show entered text and record references until exit or deletion. OS input methods and screenshots are outside this boundary.
