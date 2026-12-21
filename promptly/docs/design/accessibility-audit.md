# Accessibility audit (code review pass)

Scope: `src/components/*`, every screen in `src/app/**`, and the feature components MicCheckSheet,
CaptionStylePicker, CaptionPreview, FolderChips and Sheet. Checked against iOS VoiceOver and Android
TalkBack conventions and WCAG 2.2 AA where it applies to native apps. The Teleprompter and the Voice
Follow parts of the record screen were added on 2026-12-13 (B87, section "Teleprompter and Voice
Follow" below). Still out of scope: `modules/*` (native code with no UI).

**Status: code-level only.** Nothing below has been checked with VoiceOver or TalkBack on a device. Node
tests (`@testing-library/react-native`) confirm the props are set; they cannot confirm what a screen
reader announces, in what order, or where focus lands.

## Conventions introduced

| Need | How |
| --- | --- |
| Decorative icons / illustration circles | spread `decorative` from `src/components/a11y.ts` (`accessibilityElementsHidden` + `importantForAccessibility="no-hide-descendants"`) |
| Async status | visible text keeps `accessibilityLiveRegion` (TalkBack); `useAnnounce(message)` from `src/hooks/useAnnounce.ts` announces the same message on iOS, where live regions do nothing. `useAnnounce(msg, 'all')` only when there is no live text (throttled progress, recording start) |
| Brand-hue text | `colors.primaryText` (not `colors.primary`) |
| Small controls | 44 pt visual + `hitSlop` that stays inside the parent (Android ignores slop outside the parent bounds) |
| Toggle rows | the native `Switch` is the element (label = title, hint = subtitle); the row text is hidden so it is not read twice |
| Containers | `radiogroup` views stay non-accessible (making them `accessible` would hide their radios on iOS) |

## Fixed

### Roles, labels, states
- **Library rows** now read as one element: "title, Favorite, ~duration, date, folder", hint "Opens the
  editor", and the row menu is offered as custom actions (Favorite/Remove favorite, Move to folder,
  Duplicate, Delete, More actions). Before, iOS hid the nested "More actions" button inside the row and
  only one generic long-press action existed. Deleting via the action shows the same Undo snackbar.
- **Caption cue rows** were one accessible `Pressable` wrapping a `TextInput` and three buttons, which on
  iOS made the text field and the Split/Merge/Delete buttons unreachable with VoiceOver. The row is now a
  plain container; the timestamp is its own "Play from 0:03" button (48 pt, selected when it is the
  current cue) and the field is labelled "Caption 2, starts at 0:03" (was "Edit 2").
- Caption "Shift all" buttons: "Shift all captions 0.1 seconds earlier/later" (was "Shift all −0.1s").
- Library sort control was labelled "Last edited" (one of its options); now "Sort by".
- Settings speech language: a `✓` character as the row value → `selected` state + hidden checkmark icon.
  `ListRow` gained `selected`, and pressable rows now expose their `value` as `accessibilityValue`
  (Subscription "Free", mic-check verdict).
- Home/Takes take cards: label now includes duration and "Captioned"; Home script cards include duration.
- Paywall: plan radiogroup labelled "Plans"; plan labels include the "Save …" badge; loading spinner labelled.
- Studio: tone chips get a labelled radiogroup and explicit labels; "Compare" exposes `selected`; tool and
  section titles are headers; added words in Compare are underlined as well as green (not colour alone).
- Record screen: record button reports `busy` while starting/stopping; the timer pill is a proper element
  (`accessible`) instead of a label on a non-accessible view; the speed readout reads "150 words/min".
- Headers: EmptyState titles, Help questions, record permission title, sheet titles, overline section
  labels (Section, captions "Style", Studio labels). Overlines keep their uppercase look but get a
  sentence-case `accessibilityLabel` so VoiceOver does not spell them out.
- Decorative icons hidden across Home, Takes, Create, Onboarding, Prepare presets, Paywall, Studio,
  Library search/favourite star, ListRow, Sheet rows, MicCheck verdict, EmptyState.
- CaptionPreview (the caption overlay on the video) is hidden from screen readers: it is a visual mirror
  of the burn-in and would talk over the video; cue text is available in the cue list.

### Touch targets
- Folder chips 40 → 44 pt + slop (52 pt hit area); Studio tone chips 40 → 48 pt; Segmented items keep
  44 pt and add a 4 pt slop inside the track padding (52 pt); caption timestamps are 48 pt buttons.
- Already compliant: IconButton (48), Button (48/58), ListRow (56), Sheet rows (52), Stepper +/− (48),
  presets (56), record button (82).

### Contrast (`src/theme/__tests__/contrast.test.ts`)
Ratios before → after (WCAG AA: 4.5 text, 3 icons/outlines):

| Pair | Before | After | Fix |
| --- | --- | --- | --- |
| Light `primary` as text on background (ghost buttons, Cancel) | 4.26 | 5.38 | new `primaryText` = violet 600 |
| Dark `primary` as text on background / surfaceRaised | 4.30 / 3.85 | 8+ | `primaryText` = violet 300 |
| Light PRO badge (violet on violet 100) | 3.87 | ≥ 4.5 | `primaryText` |
| Light `danger` on background | 3.86 | 5.02 | rec 700 `#C62F3B` |
| Light `success` on white | 2.38 | 4.96 | green 700 `#1C8049` |
| Light `warning` on white | 2.04 | 5.43 | amber 700 `#9A5B00` |
| White label on Record button | 3.25 | 4.80 | `record` = rec 600 `#D92C3A` (camera record button and REC dot keep rec 500) |
| Home hero subtitle (85 % white on violet) | ≈ 3.6 | 4.60 | full `onPrimary` |

The brand violet 500 is unchanged for fills, icons and selection outlines. Dark theme semantic colours
already passed except brand-hue text.

**Input boundaries (B84, 2026-12-13).** Outlined text fields (folder / name sheet, take note, Library
search, Studio fields) used the `border` divider token in a hairline (≈ 1.2:1). They now use the
`inputBorder` token (ink 450 `#6B7188`) at 1 pt: 4.48 / 4.84 on the light background / surface and
4.09 / 3.90 / 3.66 on the dark background / surface / raised surface, all ≥ 3:1. Checked by
`contrast.test.ts` (both themes) and `src/app/__tests__/inputBorder.test.tsx` (each field renders with
the token, ≥ 1 pt). The script editor (title and body) and the caption cue fields are borderless
writing surfaces inside a screen or a card, identified by their label and position; they keep no outline.
Not yet seen in CI screenshots or on a device.

### Live regions and announcements
- Recording: start announced on both platforms; stop + "Saving your take…" (live text on Android,
  announcement on iOS); countdown digits (Android via the overlay's changing label, iOS via announce);
  Voice Follow status and camera notices announced on iOS too. The timer is no longer a live region (it
  updated twice a second and would have been read continuously by TalkBack).
- Export: the percentage text was a polite live region updating on every progress tick; now a
  `progressbar` with a value, plus announcements at 0/25/50/75 %; "Saved"/error announced on iOS.
- Captions: "Generating…" / part n of m / errors announced on iOS; "N captions ready to edit" when done.
- Studio: "Draft ready" when a result arrives; errors announced on iOS. Paywall messages, Library
  "Script deleted", mic check phases and verdict announced on iOS.
- Editor word count / "Saving…" is **no longer** a live region: it changed on every keystroke.

### Focus and modals
- `Sheet`: panel is `accessibilityViewIsModal` with `onAccessibilityEscape` (VoiceOver two-finger scrub
  closes it); focus is sent to the title ~350 ms after the modal shows; the dimmed backdrop is now
  touch-only (it was the first VoiceOver element, a full-screen "Close" button) — every sheet has its
  own Cancel/Done control and Android back closes it.
- Countdown overlay is `accessibilityViewIsModal`, so VoiceOver does not wander behind it.

### Dynamic Type and reduced motion
- `Text` caps scaling at 1.8× app-wide (unchanged). Fixed at large sizes: Button labels shrink/wrap
  instead of overflowing; Segmented labels may wrap to 2 lines; Stepper wraps its +/− control under the
  label; Sheet titles 3 lines and rows 2 lines; Sheet content scrolls (max 92 % height); ListRow values
  shrink instead of pushing the title. Countdown digits opt out of scaling (already 120 pt).
- Intentional `maxFontSizeMultiplier={1}`: caption style samples and CaptionPreview (they mirror the
  burned-in video size).
- `Sheet` slides in normally and fades with Reduce Motion (reanimated `useReducedMotion`). Native stack
  transitions follow the OS setting. Teleprompter already honours Reduce Motion (not changed here).

### RTL
Verified in code: chevrons, Home forward arrow, editor undo/redo and caption shift icons use
`flipInRtl()`; layouts use flex/start/end. Record "restart" (`play-skip-back`) is not flipped — media
transport icons are conventionally not mirrored (Material guidance), whereas the caption shift icons
are; this inconsistency is left for a design decision with a native Hebrew speaker.

## Teleprompter and Voice Follow (B87, code audit 2026-12-13)

Files read: `src/features/teleprompter/Teleprompter.tsx`, `ScriptChunk.tsx`, the prompter and Voice
Follow parts of `src/app/record/[id].tsx`, and the
prompter settings in `src/app/prepare/[id].tsx` and `src/state/settings.ts`. Code-level only, like the
rest of this audit: no VoiceOver or TalkBack session, no device.

**What already works (code)**
- Reduce Motion: `useReducedMotion()` (Teleprompter.tsx:81) turns the restart, tap-to-jump and Voice
  Follow catch-up animations into instant moves (lines 217, 231, 242). Timed scrolling itself keeps
  moving: it is the function of the screen, not decoration.
- Text size: the prompter has its own size, 18-64 pt in Prepare (default 30 pt bold), and opts out of
  OS text scaling (`maxFontSizeMultiplier={1}`, ScriptChunk.tsx:31) so Dynamic Type cannot push it past
  the reading line. Line height, width, weight, alignment and a reading guide are adjustable.
- High-contrast prompter (Prepare): yellow `#FFFF00` text on an 85 % black backdrop, 14:1 even over a
  white camera scene.
- Reading marks are not colour-only: emphasis is bold, violet and underlined; a pause mark is bold.
- Voice Follow status: the status line is a polite live region on Android and is announced on iOS
  (`useAnnounce(vfMessage)` in record/[id].tsx); errors and lost tracking use amber text plus the
  message itself, not colour alone. Recording start, stop and countdown digits are announced; the
  countdown overlay is modal and is itself the cancel button.
- Every record-screen control is an `IconButton` or `Button` with a label, or a Pressable with a role,
  label and state (record button: `busy` while starting or stopping). Speed − / + are labelled.
- Content direction follows the script (`detectDirection`), not the UI language, so a Hebrew script
  reads right to left in an English UI and the reverse.

**Findings**

| # | Finding | Impact | Suggested fix | Status |
|---|---|---|---|---|
| T1 | The prompter viewport sets `accessibilityRole="text"` and `accessibilityLabel={script}` (Teleprompter.tsx:322) without `accessible`. On iOS the label is then ignored and VoiceOver reaches each line's `Text` instead, including lines scrolled out of view; on Android the whole script becomes one content description that TalkBack may read in one go. | Unclear reading order on the core screen; a long script read as one block. | Decide the model, e.g. one accessible element with a short label ("Script, 120 words") and the lines hidden, since the prompter is read aloud by the user, not by the screen reader. Needs a device check first. | Open |
| T2 | Tap-to-jump and drag are gestures only (`GestureDetector`); there is no accessibility action. | A screen-reader user cannot move the prompter by hand. Timed mode, Voice Follow, Restart and Play/Pause still work through labelled buttons. | Add `accessibilityActions` (scroll back / forward a line, increment / decrement on an adjustable element). | Open |
| T3 | Default white text on the 45 % backdrop is 3.35:1 over a white scene (large-text minimum 3:1). Setting the backdrop to 0 % or lowering text opacity makes it scene-dependent. The record-screen shots of 71b6e9d (Android emulator's bright green test scene) agree: the script reads, but visibly lighter where the scene behind is bright; the footnote and timer pills stay clear. | Legible by default; user settings can go below 3:1. | Keep; mention High contrast in Help. | Accepted |
| T4 | Violet emphasis and pause marks over a bright scene at the default backdrop are about 1.45:1 (`violet300`). Spoken (dimmed, 40 % opacity) text is about 1.7:1 on a bright scene. | Marks and the already-read part lose legibility in bright light. Spoken text is meant to recede. | Brighter mark colour on the prompter, or a darker default backdrop when marks are present. | Open |
| T5 | Announcements during a Voice Follow take are spoken aloud by VoiceOver/TalkBack and can reach the microphone (same as item 4 under "Needs on-device verification"). | Could be transcribed and move the follow position. | Mute non-critical announcements while recording in Voice mode, after a device test shows it matters. | Open (needs device) |
| T6 | `FirstTakeTip` over the prompter and the Bluetooth hint were not re-checked for focus order against the prompter. | Unknown. | Check in the device pass. | Open (needs device) |

Render tests (2026-12-14) now pin the record screen's labels, roles and live regions:
`src/app/__tests__/record.test.tsx`, "Record: labels, roles and live regions (B87)" (record button
label and state, the modal assertive countdown, the labelled non-live timer, the polite Voice Follow
status, assertive failure and lost-sound notices, and which of these `useAnnounce` speaks on iOS vs
Android), and `src/features/teleprompter/__tests__/Teleprompter.render.test.tsx` (the viewport's role
and label as they are today, i.e. T1 is pinned, not fixed). They check props, not what a screen reader
says. The CI hierarchy check for unlabeled clickables (B87's script part, `.github/scripts/a11y-hierarchy-android.sh`)
first ran on 71b6e9d (android-e2e job 151854530770, Android emulator, English): Home 8, Setup 10,
Record 9 and Settings 13 clickable elements, none without a label. It is report only and now runs in
the android-e2e-extra job, after that job's gated checks (B51, B53-B56 gate it since N1, 2026-12-18). It reads the view tree, not what TalkBack says; iOS is not wired.

## Needs on-device verification
1. VoiceOver/TalkBack read order on Home, Library (rows + chips + snackbar), Editor, Prepare, Record,
   Take, Captions, Export, Studio, Paywall, Settings.
2. Library custom actions appear in the VoiceOver rotor ("Actions") and TalkBack actions menu with the
   right labels; `longpress` is listed once on Android.
3. Sheet focus lands on the title on both platforms (timing may need tuning); escape gesture closes it;
   TalkBack stays inside the sheet.
4. Recording announcements do not collide with the countdown or with Voice Follow speech recognition
   (announcements are spoken aloud and could be picked up by the mic — consider muting them during takes
   if it shows up in testing).
5. Stepper as `adjustable`: swipe up/down on iOS, volume keys/actions on TalkBack.
6. Toggle rows: the hint (subtitle) is read after the switch on both platforms.
7. Large text (iOS AX5 / Android 200 %): Prepare and Record controls in landscape. Paywall (B86, code
   only): above 130 % text, or in a window under 500 pt tall (phone landscape), the purchase area
   (Subscribe, Restore, price and renewal terms, Terms and Privacy) is no longer pinned: it scrolls
   right after the plans, so it cannot cover half the screen and the terms stay next to the button
   (`src/app/__tests__/paywallLargeText.test.tsx` renders it at font scale 1, 1.3, 2.0, 3.12 and in
   landscape). CI's large-text tours now also run at font scale 2.0 on Android (in addition to 1.3) and
   at AX5 (`accessibility-extra-extra-extra-large`) on iOS (`.github/scripts/`, non-gating,
   2026-12-14). Android font scale 2.0, first run on 71b6e9d (job 151854530770, emulator, portrait,
   English), screenshots reviewed: onboarding, Home, Setup, Create, editor, Settings and Paywall show
   every control; long editor titles end in an ellipsis; Setup's content scrolls under its pinned Open
   camera bar. The tour has no Record screen and no landscape. iOS AX5, first run on 52e051b (job
   151937015233, iPhone Simulator, portrait, English, 7/7), screenshots reviewed: every control is
   shown; onboarding, Setup and the paywall scroll under their pinned buttons (all three are scroll
   views). One finding: in the editor with the keyboard up, the title (three lines), folder chip,
   stats and fit meter left the body about one visible line above the pinned Record button, so at AX5
   a creator saw almost nothing of what they typed. Fixed in code (2026-12-14): above font scale 1.3,
   while the keyboard is up, the chips, the fit meter and the Record footer step aside and come back
   when it goes down (`COMPACT_EDITOR_FONT_SCALE` in `src/features/scripts/editorLayout.ts`, render test
   `editorLargeText.test.tsx`, hook test `useKeyboardVisible.test.tsx`). The title and the stats line
   (save state) stay. Seen on the iOS Simulator AX5 tour (acc191c, ios-e2e job 152115840579,
   screenshot-08-bigfont-5-editor): with the keyboard up, the title, stats line and body show, the
   chips, fit meter and Record button are out of the way, and the body has room for several more
   lines above the keyboard. The Android tours (font 2.0 and 1.3, same run) show no on-screen keyboard
   (the emulator types through its hardware keyboard), so they never reach this state; without the
   keyboard the editor at 2.0 shows title, folder chip, stats, fit meter, body and Record, nothing cut
   off. A phone check (iPhone and Android, keyboard up, largest text) is still needed.
   Prepare and Record (B86, render tests only, 2026-12-14): `prepareLargeText.test.tsx` and the
   "Record: large text and landscape (B86)" block in `record.test.tsx` render both screens at font
   scale 2.0, 3.12, in 844 x 390 landscape and landscape at 2.0. Every control is present, named and
   enabled; every text is capped at 1.8 (the prompter and countdown at 1); Prepare's only pinned
   control is Start; Record's icon buttons keep 48 pt and its landscape control column has fixed-size
   content of about 200 pt. Jest has no layout engine, so no clipping was found or fixed by these
   tests. Not proven: the Record speed row (− number +) inside its 120 pt box at 180 % text, and long
   translated footer labels; a device or emulator screenshot at these sizes is still needed.
   Status of check 7: open. B86 is partial (render tests, the Android 2.0 and iOS AX5 portrait tours
   reviewed, the AX5 editor finding above open). It closes only when screenshots of Record and of
   landscape at large text have been reviewed on a device or emulator, and the editor finding is
   resolved.
8. Hebrew: new strings in `a11y.*` need native-speaker review with a screen reader.

## Not fixed / follow-ups
- Record screen text over the live camera: fixed by B85 (code and render test only). The footnote
  (`record-footnote`), the remaining-time line (`record-remaining`), the Voice Follow status
  (`record-vf-status`) and the low-storage warning (`record-low-storage`) now sit on `styles.scrim` in
  `src/app/record/[id].tsx`, a pill of `rgba(0,0,0,0.75)`. Over a pure white scene (the worst case)
  that gives about 6.5:1 for `ink200`, 8.5:1 for `ink100` and 5.1:1 for `amber500`, all above 4.5:1.
  `src/app/__tests__/record.test.tsx` ("Record: readable status texts over the camera (B85)") checks
  the footnote, the low-storage warning and the Voice Follow status (Listening and the amber error)
  against AA text contrast with the pill over white. Not yet checked: emulator or phone screenshots of
  the pill over a real camera scene.
- Teleprompter and Voice Follow follow-ups: see the findings table in "Teleprompter and Voice Follow".
- Studio Compare: removed words use colour + strike-through, which screen readers do not convey;
  both versions are read in sequence. A spoken summary (e.g. "added: …") is a possible follow-up.
