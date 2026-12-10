# Store screenshots with captions, and the preview video (v2, 2026-12-08)

Updates `store-listing-draft.md` (screenshot plan) and `docs/marketing/launch-kit.md` §1 (preview
video) with what was added on 2026-12-08: templates, pause/emphasis marks, the fit meter, best take
and notes. Same approvals as the listing (name, claims). Captures must come from the real app;
device frames and caption bands are added around the capture, never inside it.

**Claims rule:** "on your phone" for captions holds where on-device recognition exists (enforced for
iPhone captions; not for every Android device or language). Voice Follow: say "on supported
phones" if space allows. No AI wording while the AI Studio is off.

## 1. Screenshots: order, source and caption

Headline ≤ 30 characters (checked by script), shown above the capture. Hebrew captions follow the
in-app glossary and never gender the reader. Other languages: translate from the EN column during
the native review (see `store-listing-localized-draft.md`).

| # | Screen (real app) | Headline EN | Headline HE | Source |
|---|---|---|---|---|
| 1 | Record screen, prompter over the camera, a person speaking | Your script, right by the lens | התסריט ממש ליד העדשה | Phone only (simulators show a test pattern) |
| 2 | Voice Follow running: spoken words dimmed, the next line highlighted | Scrolls as you speak | גולל בקצב הדיבור | Phone only (needs real speech) |
| 3 | Editor opened from a template: blank counter + fit meter ("Fits 30 s") | Start from a template | מתחילים מתבנית | CI capture possible (flow 17 screenshot `17-2-editor-blanks`) |
| 4 | Prompter showing `//` pauses and an `*emphasised*` word | Mark pauses and key words | מסמנים הפסקות ומילים חשובות | Phone, or simulator with a sample script (no camera needed for the prompter text) |
| 5 | Captions editor with a styled caption on the video | Captions made on your phone | כתוביות שנוצרות בטלפון | Phone (emulator video is a test pattern) |
| 6 | Takes list: one take starred as best, with a short note | Keep your best take | שומרים את הטייק הכי טוב | Phone (needs takes) |
| 7 | Export screen after "Saved" | No watermark. Ready to post. | בלי סימן מים. מוכן לפרסום. | Phone |

Sizes: App Store needs the largest current iPhone set (verify the required size at submission);
Google Play phone screenshots 9:16, at least 320 px. CI captures are for layout review only.

Sample content for captures (no real names, nothing personal): the store sample script
"3 habits for better videos", a template filled in with neutral text, and a take note like
"Best energy, slight stumble at the end".

## 2. Preview video v2 (25–28 s, portrait, no voice-over)

Apple: captured from the app itself on a real iPhone, 15–30 s, no device frames or footage that is
not the app. Play: a YouTube link; the same footage works.

| Time | On screen (real app) | Text overlay EN / HE |
|---|---|---|
| 0–3 s | Home → Create → "From a template" → pick "Quick tip" | Start from a template / מתחילים מתבנית |
| 3–6 s | Editor: fill one blank, the fit meter turns to "Fits 30 s"; tap the pause button, `//` appears | Know it fits before you record / יודעים שזה נכנס עוד לפני ההקלטה |
| 6–13 s | Record with Voice Follow: the script moves with the voice; the `//` pause holds | It follows your voice / עוקב אחרי הקול שלכם |
| 13–16 s | Speaker stops mid-sentence: the prompter waits; resumes | Pause anytime. It waits. / עוצרים, והוא מחכה |
| 16–21 s | Take screen: star the take as best → Add captions → pick a style | Captions made on your phone / כתוביות שנוצרות בטלפון |
| 21–25 s | Export → Save to Photos → "Saved" | No watermark / בלי סימן מים |
| 25–28 s | App icon + working name | Teleprompter that follows you / טלפרומפטר שעוקב אחרי הקול |

Before recording: verify on the same phone that Voice Follow holds at `//` and that the prompter
waits when the speaker stops (both are claims in the overlay). Clean status bar, native resolution,
Do Not Disturb on.

## 3. What is blocked or untested

- Captures 1, 2, 5, 6 and 7 and the whole preview video need a real phone and a person on camera.
- Capture 3 can come from CI once flow 17 has run (it is new and non-gating).
- No screenshot shows the AI Studio while it is off (founder approval needed to turn it on).

## 4. Review of the CI-framed set (2026-12-10)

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
