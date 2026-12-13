# Device coverage matrix

No physical-device testing has been performed yet (cloud development container). Fill in as runs happen.

| Device | OS | REC-01 | REC-02 | REC-03 | VF-01/02 | VF-04 | CAP-01 | CAP-03 | PROD-01 | TRIAL-01..03 | PAY-01..03 | PUR | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| iPhone 16/17 (recent) | iOS 26 | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | |
| iPhone 12/13 (older) | iOS 18 | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | |
| iPad (recent, 11" or 13") | iPadOS 26 | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | Also IPAD-01..03 (layout, recording, captions/purchases). Needed because `supportsTablet` is true (decided 2026-12-13) |
| Pixel 8/9 | Android 15/16 | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | |
| Samsung Galaxy S23/S24 | Android 15 | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | Samsung recognizer service may differ |
| Low-end Android (e.g. Galaxy A1x) | Android 13 | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | ⬜ | |
| Android 12 device | Android 12 | ⬜ | ⬜ | ⬜ | n/a (VF unsupported) | | ⬜ | ⬜ | ⬜ | n/a | ⬜ (PAY-03 is the main case) | ⬜ | |

CAP-03 (burn-in) runs only on internal builds (`preview`, `development`, the CI test APK); PROD-01 runs
on the build from a release profile (TestFlight or the Play internal track). IDs are defined in
`test-plan.md`.
