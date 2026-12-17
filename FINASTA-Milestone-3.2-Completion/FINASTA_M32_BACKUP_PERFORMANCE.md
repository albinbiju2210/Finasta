# Backup measurements and changes

The M3 Motorola result bounds the delay to work before folder selection. The 12,504-byte empty export took over two minutes. The first observed picker was roughly 161 seconds after the embedded export timestamp. That interval included scratch validation, randomness, JS scrypt, encryption and picker launch. The old app did not measure those separately. The owner requested desktop only for 3.2. An exact physical root cause or a new Android speedup cannot be established from these results.

## Timed evidence

On Windows, fresh v8 in-memory export took 11 ms to snapshot and 1 ms to serialize. Format 2 derivation consumed 285 ms of 289 ms sealing and the cipher and encoding took 3 ms. This identifies scrypt as the dominant empty-file cost on this desktop. The comparable large stage sample was 106 ms snapshot, 14 ms serialization, 334 ms derivation, 101 ms encryption and encoding. Timing is rounded and includes instrumentation overhead.

Separate full-cycle runs used the actual services in order, including scratch verification before encryption and a new local JSON file with exact readback. Each pair below is run 1 / run 2 in milliseconds. No physical picker, app scheduling or Android file provider is represented.

| Transactions | SQLite bytes | Encrypted bytes | Export | Scratch | Seal | Local write + read | Total through readback |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 536576 | 12502 | 9 / 6 | 14 / 14 | 277 / 264 | 3 / 5 | 303 / 289 |
| 118 | 544768 | 50738 | 7 / 5 | 18 / 14 | 272 / 278 | 3 / 2 | 300 / 299 |
| 2018 | 888832 | 548984 | 16 / 13 | 39 / 41 | 312 / 278 | 4 / 3 | 371 / 335 |
| 20018 | 4108288 | 5417028 | 102 / 98 | 229 / 309 | 336 / 324 | 15 / 9 | 682 / 740 |

## Implementation

- The Android local Expo module runs Bouncy Castle SCrypt on Dispatchers.Default. The existing format, UTF-8 password, N=32768, r=8, p=3, 32-byte key, 16-byte salt, 24-byte nonce, XChaCha20-Poly1305 and authenticated header are unchanged. No cost is imported. Key and password buffer cleanup remains in finally blocks. Unsupported runtimes use the original Noble implementation. Native failure is not downgraded to a cheaper operation.
- Three independent random input vectors matched between the desktop JVM implementation and Node crypto. JVM times were 564, 282 and 291 ms. No key or password logged. This does not test Expo byte-array bridging or Android scheduling.
- Export embeds the already hashed image JSON once. Verification still replays every row in isolated memory. No temporary plaintext file. The provider creates the destination, writes, reads and compares. On failure the adapter attempts removal of that new document and warns if cleanup fails.
- Preparation and preview show inline progress and support cancellation at safe boundaries including navigation blur. Expensive work already in flight may finish before cancellation is observed. Confirmed restore stays modal. No cancellation during the final write or database swap.
- The isolated build enables extra.backupTimings. Collect elapsed request, snapshot, serialization, validation, randomness, derivation, encryption, destination request, selection, write and readback markers. Picker invocation precedes visible UI. Measure actual window appearance separately with ADB and exclude user think time. No temp creation phase exists. Confirm native execution on hardware, screen response and actual memory. Compare several runs on the same phone with prior M3 before setting a numerical target. The measured multi-minute delay remains a blocker.
