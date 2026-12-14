# Store screenshots with captions, and the preview video (v3, 2026-12-13)

Updates `store-listing-draft.md` (screenshot plan) and `docs/marketing/launch-kit.md` §1 (preview
video). v3 (2026-12-13) makes the plan match `scripts/store-screenshots/manifest.json` one to one
(the 5 launch shots, same files and headlines) and the production build: captions leave the app as
an SRT file next to the video, and the AI Studio is off. Same approvals as the listing (name,
claims). Captures must come from the real app, taken in the production build (or a TestFlight
build, which has the same flags); device frames and caption bands are added around the capture,
never inside it.

**Claims rule:** "on your phone" for captions holds where on-device recognition exists (enforced for
iPhone captions; not for every Android device or language). Voice Follow: say "on supported
phones" if space allows. No AI wording while the AI Studio is off.

## 1. Screenshots: order, source and caption

The launch set is `manifest.json`: file names, EN/HE headlines and sublines live there and
`frame.py` draws them (a test keeps this table equal to the manifest). `frame.py` wraps a headline
to at most 2 lines and shrinks it to fit; there is no character limit. Hebrew captions follow the
in-app glossary and never gender the reader. Other languages: translate from the EN column during
the native review (see `store-listing-localized-draft.md`). The AI Script Studio shot is kept
apart in `manifest-ai.json` and is framed only for a build with AI enabled.

| # | File | Screen (real app, production build) | Headline EN | Headline HE | Source |
|---|---|---|---|---|---|
| 1 | `01-camera-prompter.png` | Record screen, prompter over the camera, a person speaking | Your script, right under the camera | התסריט שלכם, ממש מתחת למצלמה | Phone only (the simulator has no camera, the emulator shows a test scene) |
| 2 | `02-voice-follow.png` | Voice Follow running: spoken words dimmed, the script moving with the voice | Scrolls as you speak | התסריט זז כשאתם מדברים | Phone only (needs real speech) |
| 3 | `03-captions.png` | Captions editor of a take: the cues matched to the script, one being edited | Captions matched to your script | כתוביות שתואמות לתסריט | Phone (needs a real take); production build, whose captions editor has text and timing only |
| 4 | `05-library.png` | Home with the sample script and a few others listed | All your scripts in one place | כל התסריטים במקום אחד | CI capture possible (flow 11 screenshot `4-home`) |
| 5 | `06-export.png` | Export screen after "Saved", with the SRT file offered next to the video | Export without a watermark | ייצוא בלי סימן מים | Phone |

Sizes (Apple's "Screenshot specifications" page, re-read 2026-12-13): iPhone 6.9" 1320×2868,
6.5" 1284×2778, and 6.3"/6.1" 1206×2622 (Apple asks for at least one shot of this medium group);
iPad 13" 2064×2752, required because the app runs on iPad. Google Play phone: framed at 1080×1920
from 1080×2160 captures; Play's limits as noted in `scripts/store-screenshots/README.md` (2 to 8
per device type, 320–3840 px per side, at most 2:1; Google's help page was not reachable from
the authoring environment, re-check in Play Console). `frame.py` makes every size; the CI jobs
run `scripts/store-screenshots/checkShots.js`, which fails on a short set or a wrong size.

Sample content for captures (no real names, nothing personal): the store sample script
"3 habits for better videos", a template filled in with neutral text, and a take note like
"Best energy, slight stumble at the end".

### CI-captured drafts (simulator and emulator, for layout review)

Flow 11 (`.maestro/11-store.yaml`) captures the 5 screens that need no camera: welcome, editor,
setup, home and templates. Their captions are in `manifest-simulator.json`. Only `4-home` is also
a launch shot (row 4 above); the others are drafts until the founder picks the final set.

| Set | Where | Framed sizes | Check |
|---|---|---|---|
| en, he (iPhone) | `promptly-store-screenshots`, job `screenshots` (pinned iPhone 17 Pro Max, iOS 26.5; B65) | ios-6.9, ios-6.5, ios-6.1 (job `frame`) | 5 raw shots per set at an Apple iPhone size; 5 framed per size, exact size, no alpha |
| ipad-en, ipad-he | same job, pinned iPad Pro 13-inch (M5), iOS 26.5 | ios-13 (job `frame`) | 5 raw shots per set at an Apple 13" iPad size; 5 framed, exact size, no alpha |
| play-en, play-he | `promptly-ci`, job `android-e2e` (`play-store-android.sh`), framed by job `frame-play` | play-phone, plus the feature graphic | at least 2 raw shots per language (5 expected) within Play's limits; framed 1080×1920, no alpha |

The iOS screenshots use an app with no `EXPO_PUBLIC_*` flags, which is the production flag set.
Since B47 (2026-12-14) the Android CI test APK has the production flag set too, so `frame-play`
frames all five Play shots, the welcome shot included. Start the iOS workflow by hand: Actions >
promptly-store-screenshots > Run workflow (choose the branch), or
`gh workflow run promptly-store-screenshots.yml --ref <branch>`.

Which app (B101, updated 2026-12-14 in wave 7): job `app` reuses the `promptly-ios-sim-app` of the
promptly-ci run for the same commit once that run's `js` and `ios-build` jobs succeeded, waiting for
them (up to 85 min on a Linux runner) when promptly-ci is still building, which is the normal case on
a push. Until then it never reused anything: it only asked for runs that had already finished green,
and a push starts both workflows at the same moment (store run 49214478727 looked at 04:45; its
promptly-ci run 49214478754 finished green at 06:51). It builds the app itself (job `build-app`) when
those jobs fail, the wait runs out, or the input `rebuild` is set. The run summary names the app.

Proof that both apps give the same PNGs (B101, report only): job `compare-apps` compares this run's
raw en/he iPhone and iPad captures pixel by pixel (Pillow, `scripts/store-screenshots/compareShots.py`)
with those of the newest earlier store run of the same commit that used the other kind of app
(`pickCompareRun.js`). It prints IDENTICAL / SAME (within 8 of 255 per channel) / DIFFERENT (pixel
count, largest difference, box) / SIZE DIFFERS / ONLY IN one set for each shot, and both store run
ids, to the log and the run summary. It never fails the run. To get a pair: run the workflow once as
usual on a commit (reuses the promptly-ci app), then once more on the same commit with
`rebuild: true`. Not run on CI yet, so there is no result to quote.

## 2. Preview video v3 (25–28 s, portrait, no voice-over)

Apple: captured from the app itself on a real iPhone, 15–30 s, no device frames or footage that is
not the app. Play: a YouTube link; the same footage works. Record it from a TestFlight build, so
every screen is the one that ships.

| Time | On screen (real app) | Text overlay EN / HE |
|---|---|---|
| 0–3 s | Home → Create → "From a template" → pick "Quick tip" | Start from a template / מתחילים מתבנית |
| 3–6 s | Editor: fill one blank, the fit meter turns to "Fits 30 s"; tap the pause button, `//` appears | Know it fits before you record / יודעים שזה נכנס עוד לפני ההקלטה |
| 6–13 s | Record with Voice Follow: the script moves with the voice; the `//` pause holds | It follows your voice / עוקב אחרי הקול שלכם |
| 13–16 s | Speaker stops mid-sentence: the prompter waits; resumes | Pause anytime. It waits. / עוצרים, והוא מחכה |
| 16–21 s | Take screen: star the take as best → Captions → fix one word in the captions editor | Captions matched to your script / כתוביות שתואמות לתסריט |
| 21–25 s | Export → Save to Photos → "Saved", the SRT file offered next to the video | Export without a watermark / ייצוא בלי סימן מים |
| 25–28 s | App icon + working name | Teleprompter that follows you / טלפרומפטר שעוקב אחריכם |

Before recording: verify on the same phone that Voice Follow holds at `//` and that the prompter
waits when the speaker stops (both are claims in the overlay). Clean status bar, native resolution,
Do Not Disturb on.

## 3. What is blocked or untested

- Launch shots 1, 2, 3 and 5 and the whole preview video need a real phone and a person on camera.
- Launch shot 4 (`05-library.png`) can come from the CI capture `4-home` (iPhone, iPad, Play).
- No screenshot shows the AI Studio while it is off (founder approval needed to turn it on).
- The framed Play welcome shot waits for a CI APK with the production flag set.

## 4. Review of the CI-framed set (2026-12-10)

Kept for the record. The welcome shot (`1-welcome`) predates the 2026-12-13 welcome copy change,
so this review is superseded once the re-run on the current commit has been reviewed (§5).

Run `promptly-store-screenshots` 48418593763 (commit dda57bb). Reviewed by eye from the
JPEG previews the frame job prints into its log: EN and HE, iPhone 6.9", shots 01–05.

| Check | EN | HE |
|---|---|---|
| Headline + subline fit, no truncation | ✅ | ✅ |
| Mirroring: back chevron, list rows, card arrows, 3-step strip, segmented control order | n/a | ✅ |
| Undo/redo icons flipped in RTL (deliberate, `flipInRtl()`) | n/a | ✅ |
| Prompter preview text right-aligned | n/a | ✅ |
| "~30 שנ׳" / "~14 שנ׳" durations read correctly | n/a | ✅ |
| No real names or personal content (store sample script only) | ✅ | ✅ |

Cosmetic notes, not changed:
- Shot 01 (Set up): the "Scrolling" row is cut by the sticky "Open camera" bar, so the
  "Voice Follow" label shows its first line only. The screen scrolls; this is the capture
  position, not a layout bug.
- Phone mockups are 2–5 % larger in frames whose subline is one line (HE 01 and 05), because
  the frame layout fits the phone into the space left. Side by side in a store gallery it is
  barely visible.
- These are simulator captures for layout review; final store images still need the real
  captures in section 1 (camera, Voice Follow, captions, export).

## 5. Review of the re-captured set (2026-12-13)

Run `promptly-store-screenshots` 49170628105 (commit 0f5b903), frame job 151289609392. Reviewed by
eye from the 600×800 JPEG previews the frame job prints into its log: EN and HE, iPhone 6.9" and
iPad 13", shots 01–05 (20 frames). `checkShots.js` reported "5 file(s) OK" for every set.

| Check | iPhone EN | iPhone HE | iPad EN | iPad HE |
|---|---|---|---|---|
| Welcome uses the 2026-12-13 copy ("Captions made on your device, exported as an SRT file", "stored on your phone") | ✅ | ✅ | ✅ | ⚠️ see below |
| No claim of captions inside the video, caption looks or the AI Studio on any screen | ✅ | ✅ | ✅ | ✅ |
| Setup hint names the 10 free Voice Follow takes | ✅ | ✅ | ✅ (small) | ❌ mode missing |
| Headline + subline fit, no truncation | ✅ | ✅ | ✅ | ✅ |
| Mirroring (back chevron, card arrow, 3-step strip, segmented order, undo/redo) | n/a | ✅ | n/a | ✅ |
| No real names or personal content (store sample script only) | ✅ | ✅ | ✅ | ✅ |

**Finding — the Hebrew iPad set is short.** Welcome shows one point of three (only
"Teleprompter over your camera"), and Set up shows only Manual / Timed, with no Voice Follow mode.
Both follow `support.voiceFollow()` / `support.captions()`, which read
`isRecognitionAvailable()`. At that launch the iPad simulator, freshly rebooted into he_IL,
reported no speech recognition. The English iPad run and both iPhone runs on the same commit had all
three points. It is a capture-time condition of the simulator, not a layout bug. An under-claiming
shot is not misleading, but the set is inconsistent with the others and must not ship.

Fix (2026-12-13): `.maestro/11-store.yaml` now relaunches once if the Voice Follow point is
missing. It then asserts `onboarding-point2`, `onboarding-point3` or `onboarding-point3Srt` (new testIDs on the
welcome points) before capturing, and `mode-voice` (scrolled to, after the Setup shot). A short capture now fails the store run instead
of producing a short set. Re-run: see below.

Cosmetic notes, not changed:
- iPhone Set up: the Scrolling segment still shows "Voice F…" cut by the sticky "Open camera" bar,
  the same capture-position note as §4.
- iPad shots show the phone layout widened to tablet width (no tablet-specific layout). It is
  readable, but the editor and templates leave a lot of white space. A tablet layout is not
  planned for v1.
- Previews are 600×800 JPEG, too small to judge small-text sharpness. The PNG artifact is the
  source for upload.

**Re-run 2026-12-14** (run 49204129186, commit 283c021, frame job 151399797056): every set passed
`checkShots` (5 files, exact size) for en, he, es, pt, fr, de and ar at ios-6.9, 6.5, 6.1 and 13. The
Hebrew iPad welcome now shows all three points and Set up shows the Voice Follow mode (guard passed).
Spot-checked by eye: he iPad 01 and 05, ar 05 (RTL mirrored), de 01, fr 02. The es/pt/fr/de/ar
headlines are machine drafts pending native review.
