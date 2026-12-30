# Store screenshots: raw captures → store-ready images

`frame.py` turns raw device screenshots into framed marketing images (brand violet gradient,
headline + subline on top, the screenshot in a rounded device frame with a soft shadow) for
every locale and store size, plus the Google Play feature graphic. Offline, Python 3 + Pillow only.

> **Final store screenshots must be real captures of the app.** The two images in `sample/` are
> synthetic placeholders labelled "SAMPLE — replace with real screenshot". They exist only to
> demo the pipeline and must never be uploaded. Both stores reject screenshots that misrepresent
> the app; do not mock up screens that the app does not show.

## 1. Collect screenshots

Name the files exactly as in `manifest.json` (`01-camera-prompter.png` … `06-export.png`, the
5 launch shots; the AI Script Studio shot `04-ai-studio.png` is in `manifest-ai.json` and is only
for a build with AI enabled) and put them in one folder per platform/locale, e.g.
`~/promptly-shots/ios-en/`. `node scripts/storeClaims.js production` checks the launch manifests'
copy against the production build (no burn-in, no AI).

- **Maestro (Android, iOS Simulator):** flows save screenshots with `takeScreenshot` into
  `promptly/screenshots/` (see `.maestro/README.md`). Copy the relevant ones and rename them.
  `07-hebrew-rtl.yaml` produces the Hebrew screens.
- **By hand (physical iPhone, or any phone):** take a normal screenshot (iPhone: side + volume up;
  Android: power + volume down) and AirDrop/USB them over. Use the largest phone available:
  the script scales the capture, it cannot add detail, so upscaling from a small phone looks soft.
- Before capturing: clean status bar (full battery, no notifications, Wi-Fi on), realistic but
  non-personal script text, light or dark theme consistently across all 6.
- Any aspect ratio works; the frame follows the capture's shape.

## 2. Run

From `promptly/`:

```bash
python3 scripts/store-screenshots/frame.py --input ~/promptly-shots/ios-en --locales en
python3 scripts/store-screenshots/frame.py --input ~/promptly-shots/ios-he --locales he
# subset of sizes, custom manifest/output:
python3 scripts/store-screenshots/frame.py --input DIR --sizes ios-6.9 play-phone --out /tmp/out
# demo with the synthetic samples (regenerate them with --make-samples):
python3 scripts/store-screenshots/frame.py --input scripts/store-screenshots/sample
```

Output (git-ignored): `store-assets/out/<locale>/<size>/NN.png`, `NN` = position in the
manifest, and `store-assets/out/<locale>/play-feature/feature-graphic.png`. Missing input files
are skipped with a message, so you can run it as soon as some captures exist. Look at every
output before uploading.

Edit headlines in `manifest.json`. Keep copy honest: no ratings, awards, download counts, "#1",
or features the build does not have. `claims_to_verify_before_upload` lists what still needs
checking on devices.

## Sizes (verified 2026-10-21)

| Key | Pixels | Source |
|---|---|---|
| `ios-6.9` | 1320 × 2868 | Apple "Screenshot specifications" (App Store Connect help): iPhone Dynamic Island large display; also accepts 1290 × 2796, 1260 × 2736 |
| `ios-6.5` | 1284 × 2778 | Same page, iPhone Face ID large display (also 1242 × 2688). "Required if app runs on iPhone and screenshots for [6.9"] aren't provided" |
| `ios-6.1` | 1206 × 2622 | Same page. Its summary of required sizes now reads "iPhone: At least one screenshot for iPhone with Dynamic Island (medium display)"; also accepts 1179 × 2556. Generated so this is covered either way |
| `ios-13` | 2064 × 2752 | Same page (re-read 2026-12-13), iPad 13" display; also accepts 2048 × 2732. Required because the app runs on iPad (`ios.supportsTablet`). Frame iPad captures with `--sizes ios-13` |
| `play-phone` | 1080 × 1920 | Google Play phone screenshots, 9:16. Google's help page (support.google.com) was **not reachable** from the authoring environment; secondary sources give 320–3840 px per side, aspect between 1:1 and 2:1 (16:9/9:16 recommended, ≥ 1080 px for promotion), up to 8 per device type. Re-check in Play Console when uploading |
| feature graphic | 1024 × 500 | Google Play feature graphic (same caveat; JPEG or 24-bit PNG, no alpha) |

Apple: PNG/JPEG, no alpha channel, up to 10 per size. All outputs are RGB PNG (no alpha).
A tablet-shaped capture (about 4:3) gets smaller frame corners than a phone capture.

## Checks (`checkShots.js`)

`node scripts/store-screenshots/checkShots.js --dir DIR [--prefix P] --rule RULE [--count N | --min N --expect N]`
counts the PNGs of one set and checks each size against the store's list for that device class
(`apple-iphone`, `apple-ipad` for raw captures; `ios-6.9`, `ios-6.5`, `ios-6.1`, `ios-13`,
`play-phone`, `play-feature` for framed output, exact size and no alpha; `play-raw` for Play's
320–3840 px and 2:1 limits). It prints `::error::` lines and exits 1 on a problem. CI runs it in
`promptly-store-screenshots` (jobs `screenshots` and `frame`) and in `promptly-ci` (job
`frame-play`). Its tests are in `__tests__/`.

## CI: `promptly-store-screenshots` (B101, B110)

- **App:** job `app` (Linux) runs `pickCiApp.js` on the GitHub API responses and reuses the
  `promptly-ios-sim-app` artifact of the `promptly-ci` run for the same commit whose `js` and
  `ios-build` jobs succeeded (its `ios-build` sets no `EXPO_PUBLIC_*` flag, so it is the production
  flag set; `js` runs the tests that check that). When that run is still building (the normal case on
  a push, both workflows start together) the job waits for it, up to `CI_APP_WAIT_MINUTES`. When those
  jobs fail, the wait runs out, or there is no such run, job `build-app` builds the app as before. The
  run summary says which app was used. Run the workflow with `rebuild: true` to build anyway.
- **Reused vs built (report only):** job `compare-apps` compares the raw en/he PNGs with those of an
  earlier store run of the same commit that used the other kind of app (`pickCompareRun.js`,
  `compareShots.py`, Pillow) and prints a per-shot result with both run ids. It never fails the run.
- **Simulators (B65):** Xcode `XCODE_VERSION`, iPhone `STORE_SIM_IPHONE`, iPad `STORE_SIM_IPAD` on
  `IOS_SIM_RUNTIME` (workflow env, also read by `capture-intl.sh`), chosen with
  `.github/scripts/select-xcode.sh` and `.github/scripts/ios-sim-udid.py`; a missing one fails the job.
- **Languages:** job `screenshots` captures en and he (iPhone and iPad) exactly as before. Job
  `screenshots-intl` captures es, pt, fr, de and ar with `capture-intl.sh`, one runner for the
  iPhone and one for the iPad (`STORE_LANGS_INTL` in the workflow; turn it off with `intl: false`).
  Their sample scripts and simulator locales are `sample_scripts` in `manifest-simulator.json`.
- **Checks:** each capture job fails unless each of its sets has 5 shots of an accepted Apple size;
  the frame job frames every language and fails unless every framed set (each language × ios-6.9,
  ios-6.5, ios-6.1, ios-13) has 5 shots of the exact size.
- **Review:** the es, pt, fr, de and ar copy (headlines, sublines, taglines, sample scripts) are
  machine drafts awaiting native review (`native_review_pending` in both manifests). Do not upload
  those sets before that review.

## Hebrew / RTL

For `he` the text block is right-aligned and laid out right-to-left. Fonts: Inter (Latin; CI
installs `fonts-inter`) or DejaVu Sans; Hebrew uses FreeSans or DejaVu Sans (Inter has no Hebrew glyphs).
The script prints whether Pillow has **libraqm**:

- **yes** (this environment): full Unicode bidi and shaping, mixed text like "AI" or "SRT" is correct.
- **no**: a simple fallback reorders each line into visual order (RTL runs reversed, Latin/digit
  runs kept left-to-right). It handles the manifest's copy, but it is not a full bidi
  implementation: no bracket mirroring, no nested levels, and punctuation between Latin words
  inside Hebrew may land on the wrong side. Check Hebrew outputs by eye; install Pillow with
  libraqm (`apt install libraqm0` / `brew install libraqm`) for production renders.
  Preview the fallback with `PROMPTLY_NO_RAQM=1`.

The product name "Promptly" (working name, not final) stays Latin in the Hebrew feature graphic.

**Arabic** (`ar`) uses DejaVu Sans (Arabic and Latin in one face) and needs libraqm: Arabic letters
change shape by position, which the fallback cannot do, so `frame.py` exits with an error for `ar`
without libraqm. The CI frame job installs `libfribidi0`, which Pillow's wheel loads for libraqm.
