# iOS CI: pinned Xcode and simulator, Pods cache, ccache, App Attest check (2026-12-14)

Applies to `.github/workflows/promptly-ci.yml` jobs `ios-build` and `ios-e2e`,
`.github/scripts/ios-e2e.sh`, `promptly-ios-stress.yml` and `promptly-store-screenshots.yml`. Items
B58, B65 and B112 of `docs/launch/autonomous-backlog-2026-12-13.md`.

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

### Other iOS workflows (B65, wave 7)

| Workflow | Xcode | Simulator | Missing pin |
|---|---|---|---|
| `promptly-ios-stress.yml` | `XCODE_VERSION` 26.6 | iPhone 17 Pro, iOS 26.5 (the ios-e2e device) | Xcode: fallback with `::warning::` (see below); iPhone: job fails |
| `promptly-store-screenshots.yml` (build-app, screenshots, screenshots-intl) | `XCODE_VERSION` 26.6 (workflow env) | `STORE_SIM_IPHONE` iPhone 17 Pro Max, `STORE_SIM_IPAD` iPad Pro 13-inch (M5), `IOS_SIM_RUNTIME` iOS 26.5 | Xcode or iPhone: job fails; iPad: `::error::` and the iPad set checks fail, as before |

The store pins are what the old "first Pro Max / 13-inch iPad of the newest runtime" logic picked in
every green store run on image 20261207 (run 49214478727: raw iPhone shots 1320x2868), so the
screenshot sizes stay the same. `capture-intl.sh` reads the same env values (its defaults are equal;
`screenshotWorkflows.test.js` checks that). No workflow uses `ls Xcode_* | sort -V | tail` any more
(tests forbid it in the store workflow and the stress workflow).

### select-xcode.sh fallback: fail-loud stays the default

`select-xcode.sh` has an opt-in fallback, `XCODE_FALLBACK=<major>`: when the pinned Xcode is missing it
selects the newest installed `<major>.x` whose name is plain numbers (never `Xcode_26.6_beta.app` or a
release candidate) and whose build number is not a beta build (Apple's betas end in a lowercase letter,
for example 17F5038g), prints a `::warning::` naming both versions and writes it to the job summary.
`scripts/__tests__/iosCiPins.test.js` runs the script against a fake `/Applications` (it picks 26.5
when 26.6 is missing, compares 26.10 above 26.9, and never takes a beta).

Only `promptly-ios-stress.yml` opts in: it is a report-only nightly tally of a prebuilt app, where
Xcode only provides `simctl`, so a missing 26.6 should not cost the night's numbers. `promptly-ci`
and `promptly-store-screenshots` stay fail-loud on purpose: a silent Xcode change could change the
build (ios-build) or the simulator runtime and the store screenshots, and a red job with the list of
installed Xcodes is the cheaper signal there.

## CocoaPods download cache (B58)

Only `~/Library/Caches/CocoaPods/Pods` is cached: the downloaded sources of remote pods, mainly the
git clones of PurchasesHybridCommon and RevenueCat (about 67 s of the 121 s pod install in run
49170628113). CocoaPods files each download under its exact version and podspec checksum, and
`pod install` still resolves everything as before, so a cache hit gives the same Pods. The key includes
`package-lock.json`, `app.json`, `plugins/**`, the Xcode version and the runner OS and arch. It has no
restore-keys. Podfile.lock cannot be in the key because `ios/` is generated after the cache step. The
pod install step prints the Podfile.lock sha256 so that runs with and without a cache hit can be compared.

Not cached on purpose: DerivedData and SwiftPM checkouts. They hold build products or resolved
packages, and a wrong key could change what is built.

## ccache (B58, wave 7)

`ios-build` now compiles C, C++ and Objective-C through ccache, with React Native 0.88's own
integration (no edit to the generated `ios/`):

- `Install ccache`: Homebrew's ccache (not an npm dependency), then
  `CCACHE_COMPILERCHECK=string:<xcodebuild -version>` so the compiler identity ccache hashes is the
  exact Xcode version and build, not the mtime of whichever `clang` it finds.
- `Pod install` runs with `USE_CCACHE=1`. Expo's Podfile passes that to `react_native_post_install`
  (`ccache_enabled?`), which sets `CC`, `LD`, `CXX` and `LDPLUSPLUS` of the projects to
  `node_modules/react-native/scripts/xcode/ccache-clang.sh` / `ccache-clang++.sh`. Those use RN's
  `ccache.conf` (depend mode, file clone, inode cache, RN's sloppiness list). The step looks for RN's
  `[Ccache]: Setting CC, LD, CXX & LDPLUSPLUS build settings` line and prints a `::warning::` when it
  is missing. It does not accept the bare `[Ccache]` prefix: `[Ccache]: Ccache found at ...` prints
  whenever ccache is on PATH, even when `ccache_enabled` is false and the settings were not applied.
- `CCACHE_DIR` is `$GITHUB_WORKSPACE/.ccache` (max 2 GB), kept by step `ccache cache` with
  `actions/cache` pinned to the same SHA as the Pods cache. Key: runner OS and arch, Xcode version,
  and the hash of `package-lock.json`, `app.json`, `plugins/**` and `modules/**`.
- No restore-keys, on purpose. RN's `ccache.conf` sets `sloppiness=modules`, so clang module contents
  are not part of the hash; a cache is therefore only reused for exactly the same native inputs.
  A change to any of those files starts with an empty ccache (as slow as before, never wrong).
- `ccache -z` before xcodebuild and `ccache statistics` (`ccache -s -v`, always) after it show the
  hits and misses of each build. Swift files are not covered by ccache.

Expected: the first run on a key is as slow as before (plus the cache upload); a second push with no
native change restores the cache and shows hits. Not measured yet (needs two CI runs).

Measured so far (2026-12-14/15): ios-build on 52e051b, cdb609d and acc191c took about 40 minutes in
xcodebuild and ccache counted 0 reads, 0 files. On acc191c the build log shows 1,378 CompileC and
96 SwiftCompile steps, and 1,612 compile commands naming `ccache-clang.sh`: Xcode did use RN's
wrapper, but no ccache call reached `CCACHE_DIR`. So the compiles do not see the job's `CCACHE_*`
variables (or `CCACHE_BINARY`, which the wrapper execs; empty, it runs plain clang). Since then
`Install ccache` also writes `cache_dir`, `max_size` and `compiler_check` into ccache's system config
(`$(brew --prefix)/etc/ccache.conf`, read whatever the environment; RN's `ccache.conf` sets none of
the three) and puts `CCACHE_BINARY` into the job environment, and `ccache statistics` also counts the
files in ccache's macOS default directory.

On 9d6392b (ios-build job 152177188804) that worked: ccache counted 1,378 misses (every CompileC
step), 2 uncacheable calls, and wrote 1.3 GB to `CCACHE_DIR`; the default directory stayed empty.
But the job had restored an empty cache saved under the same key by an earlier run (before ccache
worked), and actions/cache does not save over a primary-key hit ("not saving cache"), so the 1.3 GB
was dropped. The key prefix is now `promptly-ios-ccache-v2-`, and the build step prints how many files
were restored before xcodebuild starts. The first successful v2 build saves its cache; a later build
with no native change should show hits.

Measured with hits: 819e900 saved the v2 cache (1.3 GB, job 152200695651, xcodebuild 30.4 min, all
misses); the next push, 6196601 (job 152239673644), restored it (4,424 files) and ccache counted
1,378 hits of 1,378 (100 %). xcodebuild took 11.0 min instead of about 30, and the whole ios-build job
14.4 min instead of about 43. Swift compiles (96 steps) are not cached. A change to package-lock.json,
app.json, plugins/ or modules/ starts a new key with an empty cache (one slow build, then fast again).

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
