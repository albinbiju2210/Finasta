# Open issues and decision gates

**PARTIALLY COMPLETE. Keep release blocked.**

| Priority | Open gate | Evidence to close |
| --- | --- | --- |
| Blocker | Desktop-only scope | Identified Motorola, isolated installation, offline startup, full financial acceptance including multiple cards, cold restart, interrupted recovery and reconciliation |
| Blocker | Production identity and signing | Confirm real package and certificate continuity, provision the legitimate key securely, check version progression and replace template launcher art with approved assets |
| Blocker | Android backup and capacity | Validate local file picker, export readback, cancel, incorrect credentials, tamper, near-limit import, interruption, memory and UI responsiveness |
| Blocker | Activation authority | Owner-approved migration window, verified original-version rollback and explicit approval for the exact build. No authorization for release or live data in this milestone |
| Medium | Web storage compatibility | Test additional browsers, suspended pages, older open clients and restricted storage. Current evidence covers Chrome with Web Locks |
| Medium | Release reproducibility | Generated native acceptance project has test signing and test identity only. Configure a protected release pipeline, enforce manifest and bundle checks and independently validate the final production package |
| Medium | Capacity and OS backup | Android automatic backup disabled. Require a verified, accessible encrypted copy before any destructive action. Test device transfer behavior independently |

No physical pass can be inferred from the desktop test count. The app initializer already upgrades on open. Do not point this checkout at live storage to investigate a version.
