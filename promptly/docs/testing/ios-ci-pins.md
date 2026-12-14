# iOS CI: pinned Xcode and simulator, Pods cache, App Attest check (2026-12-14)

Applies to `.github/workflows/promptly-ci.yml` jobs `ios-build` and `ios-e2e` and
`.github/scripts/ios-e2e.sh`. Items B58, B65 and B112 of `docs/launch/autonomous-backlog-2026-12-13.md`.

## Pins (B65)

| What | Value | Where it is set |
|---|---|---|
| Xcode | 26.6 (build 17F113) | `XCODE_VERSION` in both iOS jobs, applied by `.github/scripts/select-xcode.sh` |
| Simulator runtime | iOS 26.5 | `IOS_SIM_RUNTIME` (ios-e2e) |
| iPhone | iPhone 17 Pro | `IOS_SIM_IPHONE` (ios-e2e), chosen by `.github/scripts/ios-sim-udid.py` |
| iPad | iPad Pro 13-inch (M5) | `IOS_SIM_IPAD` (ios-e2e) |

These are what the old "newest Xcode / first iPhone of the newest runtime" logic picked in every green
run on runner image macos-26-arm64 20261207 (for example run 49170628113's jobs ios-build and ios-e2e).

- A missing Xcode fails the job with `::error::` and lists the installed Xcodes. Betas cannot be
  chosen (the version must be a plain number and `xcodebuild -version` must report exactly that version).
- A missing iPhone model or runtime fails `ios-e2e.sh` at setup, as "no iPhone simulator" did before,
  and prints the available runtimes and the devices on the wanted runtime.
- A missing iPad prints a `::warning::` and skips the iPad tour and flow 20. They are non-gating, as before.
- To move on purpose: pick the new values from that error output, change the env values in
  `promptly-ci.yml`, and expect the screenshot sizes to change if the device model changes.
- Not pinned yet: `promptly-ios-stress.yml` and `promptly-store-screenshots.yml` still pick the newest
  Xcode and their own simulators. They can call the same two scripts.

## CocoaPods download cache (B58, partial)

Only `~/Library/Caches/CocoaPods/Pods` is cached: the downloaded sources of remote pods, mainly the
git clones of PurchasesHybridCommon and RevenueCat (about 67 s of the 121 s pod install in run
49170628113). CocoaPods files each download under its exact version and podspec checksum, and
`pod install` still resolves everything as before, so a cache hit gives the same Pods. The key includes
`package-lock.json`, `app.json`, `plugins/**`, the Xcode version and the runner OS and arch. It has no
restore-keys. Podfile.lock cannot be in the key because `ios/` is generated after the cache step. The
pod install step prints the Podfile.lock sha256 so that runs with and without a cache hit can be compared.

Not cached on purpose: DerivedData, SwiftPM checkouts and ccache. They hold build products or resolved
packages, and a wrong key could change what is built. The xcodebuild step (about 40 min) is therefore
unchanged. Measure first, then decide on ccache with a key that includes the whole native input set.

## App Attest entitlement (B112)

ios-build step "App Attest entitlement after prebuild (report only)" runs
`.github/scripts/appattest-entitlement.py`. It reports whether
`com.apple.developer.devicecheck.appattest-environment` is in the prebuilt `.entitlements`, and never
fails the job. Expected today: MISSING. See `docs/architecture/ai-proxy.md` (Native setup) for what to
do before AI is turned on.

## Not done

- B104 (iOS cold start): deferred. The simulator has no equivalent of `am start -W`. `simctl launch`
  returns when the process is spawned, not when the first frame is drawn. A useful number needs either a
  first-render marker in the app's log (app code) or an `xctrace` App Launch recording. Neither can be
  checked without a Mac, and a number that measures only process spawn would mislead.
- B105 (re-run when no macOS runner is acquired): deferred. It needs a `workflow_run` workflow with
  `actions: write`, which is a new token permission.
