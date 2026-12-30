# Dependency audit (updated 2026-12-09)

## 2026-12-09
- **app** (`npm audit --omit=dev`): unchanged from 2026-12-07: 10 (1 critical, 4 high, 5 moderate),
  the same build-tooling packages. Still not fixed, for the same reason (the fix moves Expo and native
  modules to newer patches; take it as its own change after the first device test).
- **server/**: 0.
- **Licenses** (917 packages in the production tree, which also includes build tooling): MIT 790, ISC 52,
  BSD-3 23, Apache-2.0 21, BSD-2 10, BlueOak-1.0.0 6, MPL-2.0 3, others permissive (0BSD, Unlicense,
  CC0, Python-2.0, CC-BY-4.0). No GPL/AGPL-only package. Notes:
  - `node-forge` is "BSD-3-Clause OR GPL-2.0": we use it under BSD-3; build tooling only.
  - MPL-2.0 is `lightningcss` (CSS build tooling, not in the app); CC-BY-4.0 is `caniuse-lite` data
    (build tooling).
  - **Done the same night:** Settings › Open-source licenses lists the 82 packages in the JS bundle
    plus every direct dependency, each with its own license text (`src/generated/licenses.json`, made
    by `scripts/licenses.js` from the bundle's source map; a unit test fails when a dependency changes
    without regenerating). All 82 are MIT or ISC. Native libraries pulled in by CocoaPods /
    Gradle (RevenueCat native SDKs, React Native's bundled C++ libraries such as folly, boost, glog,
    fmt) are listed too since 2026-12-14 (`nativeDependencies()` in `scripts/licenses.js`, from a
    curated table checked against podspec/Gradle declarations; not yet generated from the resolved
    Podfile.lock / Gradle graph).

## 2026-12-07
- **server/**: `npm audit` found 4 (3 high, 1 moderate), all in `wrangler` and its local simulator
  (`miniflare`, `undici`, `ws`): development and deploy tooling, not code that runs in the Worker.
  Fixed with `npm audit fix` (no major upgrades, lockfile only): 0 left. Server typecheck and 73
  tests pass.
- **app** (`npm audit --omit=dev`): 10 (1 critical, 4 high, 5 moderate), all in build tooling that
  runs on the developer machine or CI, none in the app bundle: `cross-spawn` (critical, Windows
  only), `@expo/cli`/`zod`, `node-forge`, `ws`, `terser`, `glob`, `minimatch`, `@expo/fingerprint`.
  `npm audit fix` (no --force) would clear 7 of them (3 moderate left), but it does so by moving
  Expo to 58.0.26 and native modules to newer patches (`expo-modules-core` 58.0.23 → 58.1.0,
  `expo-file-system`, `expo-constants`, …). That changes code that runs on the phone, so it was
  **not applied** during stabilization and before the first device test. Recommended: take the
  Expo SDK 58 patch update as its own change after the first device test, with a full CI run and
  a repeat of the device smoke test.

## 2026-11-01

`npm audit --omit=dev`:

- **server/** (the AI proxy Worker): 0 vulnerabilities.
- **app**: 17 advisories (1 low, 13 moderate, 3 high; was 12 on 2026-10-30), all in **build tooling**,
  none in code that ships inside the app bundle (no app source imports any of these packages). New since
  the last check: `glob`, `minimatch` (via `@expo/fingerprint`, `@expo/config-plugins`) and
  `expo-sharing`, which is flagged only through its build-time config plugin (`@expo/config-plugins`).
  The server's `zod` is 4.6.7 (not the affected 3.x line). Earlier list:
  - `@expo/cli`, `@expo/config`, `@expo/metro-config`, `@expo/prebuild-config`, `@expo/config-plugins`,
    `@expo/local-build-cache-provider` → transitive `zod` 3.x (memory exhaustion on oversized input),
    `deepmerge` (prototype poisoning), `node-forge` (signature verification), `uuid` via `xcode`.
  - They run on the developer machine / CI during prebuild, bundling and `expo start`, on our own config
    files — not on user input, and not on the phone.
  - npm's suggested fix (`npm audit fix --force`) downgrades to Expo 51: not applied. They are resolved
    by Expo SDK patch releases; take them with the next `expo` patch update (versions from
    `node_modules/expo/bundledNativeModules.json`).

## 2026-12-30

`npm audit --omit=dev`:

- **server/**: 0 vulnerabilities.
- **app**: 18 advisories (1 critical, 7 high, 10 moderate). Same picture: build tooling (`cross-spawn` on Windows
  only, `@expo/cli`, `zod`, `node-forge`, `ws`, `js-yaml`, `terser`, `glob`, `minimatch`). New: `css-select`,
  `css-what` and `domutils` through `react-native-svg`'s CSS part; they are not in the generated licence list of
  bundled packages. `semver` 7.8.5 (slow range parsing) is in that list; the app's own code never calls it and
  gives it no user text.
- Not applied: the fixes move Expo or replace `react-native-svg` with version 10. Take them with the next Expo SDK 58
  patch, after the first device test and with a full CI run.

Re-run before a store submission: `npm audit --omit=dev` (app) and `cd server && npm audit --omit=dev`.
