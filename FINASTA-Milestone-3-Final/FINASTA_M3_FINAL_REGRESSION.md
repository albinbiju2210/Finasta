# Regression on the final Android adjustment

One full run on the project with an isolated SQLite guard, node --test --test-concurrency=1. 185 passed, 0 failed, 0 skipped, 0 cancelled, 0 todo in 39.894 s. This includes card accounting, restore and migration coverage. No migration changes.

In the isolated visual build workspace with the same liquid.tsx file, TypeScript, ESLint, Expo lint and Android export passed. Offline release APK and AAB built in 11 min 6 s with Gradle deprecation warnings. Both test signatures verified. The installed APK digest matched the new artifact. The Android screen with empty balances was light after the adjustment.

The browser resolves liquid.web.tsx separately. No web implementation changed. Reused 3.2 browser acceptance and screen references. No new browser run. The regression suite does not establish device timing or release identity. See the separate on-device evidence and pending production signing report.
