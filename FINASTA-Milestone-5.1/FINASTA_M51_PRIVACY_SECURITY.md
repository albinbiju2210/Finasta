# Privacy and provider boundary

Local by default and the only enabled execution path. CloudProvider.available is false and classify always rejects. No external SDK, key, telemetry, analytics upload, prompt log, background service or new permission. SQLite access is limited by code paths and a scoped reader. This is an application boundary, not a sandbox for untrusted JavaScript. No language model runs inside the process. Tests turn SQLite query_only on for every question. Production connection settings are unchanged.

Each chat exists only in the mounted screen. Users can delete a chat. Popping the route releases history. Backgrounding alone does not erase it. Keyboard software, OS previews and screenshots are outside this protection. No new backup content or persisted transcript. A restore remounts navigation.

Before any remote integration require an approved backend with server-held credentials, explicit per-request opt-in and disclosure of destination, fields, purpose, retention and revocation. Minimize and redact input, authenticate and limit requests, validate proposed intents against the allowlist, reject ungrounded output and calculate amounts locally. Never send the database, ledger, transcript or unrestricted tool capability. Reassess network permissions and retention before rollout.
