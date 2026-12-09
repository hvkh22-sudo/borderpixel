# Code review 2026-12-09 (features since Dec 8)

Scope: `git diff b716354 HEAD -- promptly/src` without `localization/`, `generated/` and tests
(HEAD was 1c4110c when the review started), about 59 files and 4k lines. Read-only review. Each
finding was traced in the code; findings 1, 3, 4 and 6 were also reproduced with temporary Jest
probes (real SQLite through `src/app/__tests__/testUtils.tsx`). The probes were deleted afterwards.
`npx tsc --noEmit` is clean.

## Summary

No high-severity bug found. Two medium findings:

- **Script data loss in the editor.** The new header "Insert pause" button (and the older Paste
  button) works before the script has loaded. If loading takes longer than the 600 ms autosave,
  the stored script is overwritten with `//` and an empty title. The screen keeps showing the
  original text, so the user does not notice.
- **Safe-zone guide is mirrored in Hebrew and Arabic.** React Native swaps absolute `left` to the
  right edge in RTL layouts, so the wide band for the like/comment column is drawn on the wrong
  side.

Five low findings: a pause mark inserted at an old cursor offset, Markdown import losing `*emphasis*`
and asterisk or number text, the licenses rows announcing "selected" instead of expanded, a pause
counted in the estimate but not shown, and a best-take double tap.

Recordings: nothing new deletes or overwrites a take. The new `muxAudio` guard matches every caller,
and both pickers delete only their own cache copy. The SQLite migration is safe for users upgrading.

## Status after fixes (same night)

All seven fixed with tests; 923 app tests pass, typecheck and lint clean. None checked on a device.

| # | Fix | Test |
|---|---|---|
| 1 | Pause and Paste disabled until the script has loaded; `schedule` writes nothing before the first load | `reviewFixes.test.tsx` "cannot overwrite the stored script before it has loaded" (fails without the fix) |
| 2 | Guide container laid out `direction: 'ltr'`, so band x values stay physical | `record.test.tsx` asserts the style; **RTL on a device not checked** |
| 3 | Saved cursor cleared after Undo/Redo, the Studio reload and Paste (pause goes at the end) | two editor tests (both fail without the fix) |
| 4 | `.md` import keeps `*emphasis*`, turns bold and `_italic_` into `*…*` where that is a valid mark, leaves `2 * 3 * 4` and numbered markers (`1.`, `2)`) | `textImport.test.ts` (earlier expectations that dropped numbers and emphasis were changed on purpose) |
| 5 | `ListRow` gains `expanded` (chevron down/up, `accessibilityState.expanded`); licenses rows use it | `licenses.test.tsx` |
| 6 | `countPauses` counts only the pauses `markSpans` shows | `marks.test.ts` |
| 7 | Best-take button toggles its shown state at once and writes in order; on a failed write it shows what is stored | `takeReview.test.tsx` (double tap fails without the fix; failed write) |

## Findings

| # | Severity | Where | One line |
|---|----------|-------|----------|
| 1 | medium | `src/app/scripts/[id].tsx:221-236`, `:345-356`, `:175` | Pause (and Paste) before the script loads: autosave overwrites the stored script with `//` and an empty title |
| 2 | medium | `src/features/recording/SafeZoneGuide.tsx:23`, `:30` | In an RTL layout `left: b.x` is swapped to the right edge, so the bands are mirrored in Hebrew and Arabic |
| 3 | low | `src/app/scripts/[id].tsx:198-204`, `:221-236` | `selection.current` is not reset when the text is replaced, so a pause can land mid-word |
| 4 | low | `src/features/scripts/textImport.ts:83`, `:87` | `.md` import removes the app's own `*emphasis*` marks and damages `2 * 3 * 4` and `1.` lines |
| 5 | low | `src/app/settings/licenses.tsx:36` | An expanded license row is shown and announced as "selected" with a checkmark, not as expanded |
| 6 | low | `src/features/teleprompter/marks.ts:55-57` | `countPauses` counts a `//` inside `*…*` that is displayed as plain text |
| 7 | low | `src/features/recording/TakeReview.tsx:58-65` | Best-take toggle is not single-flight: a quick double tap leaves it on |

### 1. Pause or Paste before load overwrites the script (medium, data loss)

**Code.** The header buttons `editor-pause` and `editor-paste` are enabled from the first render.
`insertPauseMark` reads `body` (still `''` before load) and calls `onBody('//')`. That calls
`schedule(title='', '//')`, which marks the editor dirty and starts the 600 ms autosave. The first
load runs `scripts.get`, `listVersions` (builds without AI), `markOpened` and `folders.list`. Only
then does it reset `latest.current` to clean. If the timer fires first, or the screen unmounts
first (`flush` in the effect cleanup), `scripts.update(id, { title: '', body: '//' })` runs. The
load then shows the old text from its earlier read, and nothing writes it back. `scripts.update`
keeps no version, so the text is gone.

**Reproduction (verified).** With `markOpened` delayed by 1 s, open the editor and press
`editor-pause` right away, then wait 1.5 s. The database holds `{"title":"","body":"//"}` while the
input still shows the original body. On a phone, this happens when the first read is slow: a busy
database at launch, a low-end device, or a large script. It also happens if the user taps Pause
and leaves the screen before the load finishes. Paste had the same hole before this range; Pause
adds a second, easier path, because it needs no clipboard content.

**Minimal fix.** Add `disabled={!loaded}` to the Pause and Paste `IconButton`s. Also guard the
write path itself: `if (!loadedOnce.current) return;` at the top of `schedule` (or `flush`).

### 2. Safe-zone guide mirrored in RTL (medium)

**Code.** Each band is placed with `left: b.x`. React Native swaps `left`/`right` styles in an RTL
layout by default (`I18nUtil.doLeftAndRightSwapInRTL` defaults to true on Android, and
`RCTI18nUtil` calls `swapLeftAndRightInRTL:true` on iOS; checked in `node_modules/react-native`).
The app forces RTL for Hebrew and Arabic (`syncLayoutDirection`). `safeZones.ts` puts the 15 %
"like / comment / share" column on the physical right and a 5 % margin on the left. In Hebrew,
the 15 % band is drawn at the left edge and the right edge gets only 5 %.

**Reproduction.** UI language Hebrew → Prepare → turn on "App safe zones" → Record, portrait.
The wide side band is on the left. The unit tests cover only the pure geometry, so they pass.

**Minimal fix.** Add `direction: 'ltr'` to `styles.fill` in `SafeZoneGuide.tsx`, so that the
children's `left` is the physical left. Another option: position bands with
`I18nManager.isRTL ? { right: b.x } : { left: b.x }`. Open question: whether TikTok and Reels
mirror their own button column for RTL viewers. Either way, the guide should not depend on the
creator's UI language. Check on a device after the fix.

### 3. Pause inserted at a stale cursor offset (low)

**Code.** `selection.current` is updated only by `onSelectionChange`. Three paths replace the text
without resetting it: `applyHistory` (Undo/Redo), the focus-reload branch (returning from Studio)
and `pasteAppend`. `insertPause` only clamps the offset to the text length.

**Reproduction (verified in Jest).** Place the cursor at offset 12 of "Original text that is
fairly long here". Studio rewrites the script to "AI wrote a different opening", and the user
returns to the editor. Pressing Pause gives "AI wrote a d // ifferent opening". On a device, a
focused input may report a new selection after the programmatic change. An unfocused input
(keyboard dismissed, or back from Studio) reports nothing, so the old offset is used.

**Minimal fix.** Set `selection.current = null` (append at the end) in `applyHistory`, in the
focus-reload branch and in `pasteAppend`.

### 4. Markdown import loses emphasis marks and some text (low)

**Code.** In `stripMarkdown`, the italic rule `(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)` removes
single asterisks. Those asterisks are exactly the app's own emphasis mark. The rule also does not
require "no space inside", unlike `EMPHASIS_RE` in `marks.ts`. The list rule drops a leading
number with `.` or `)`.

**Reproduction (verified).** A file `a.md` containing `Say *this* now // ok` imports as
`Say this now // ok`: the emphasis is lost. `2 * 3 * 4` imports as `2  3  4`. `1. First thing`
imports as `First thing`, so the spoken "one" of a numbered script is gone. `.txt` files are not
affected.

**Minimal fix.** Keep `*x*` as it is, and turn `_x_` into `*x*` (the app's mark). Give the italic
rule the same inner no-space conditions as `EMPHASIS_RE`, so `2 * 3 * 4` stays intact. Keep
numbered list markers (`1.`), because they are spoken; drop only `-`, `*` and `+` bullets.

### 5. Licenses rows announce "selected" (low, accessibility)

**Code.** `ListRow selected={expanded}` shows a checkmark and sets
`accessibilityState.selected`. VoiceOver and TalkBack say "selected" for an open license and give
no expanded or collapsed state.

**Reproduction.** Settings → Open-source licenses → tap a package. The text opens, and VoiceOver
reads "<name>, selected".

**Minimal fix.** Give `ListRow` an `expanded?: boolean` prop that maps to
`accessibilityState.expanded` and shows a chevron, not a checkmark. Use it here in place of
`selected`.

### 6. Pause inside emphasis counted but not shown (low)

**Code.** `markSpans` treats a `//` inside `*…*` as plain text, but `countPauses` matches
`PAUSE_RE` on the whole text. Probe result: `countPauses('*a // b*') === 1`, while the spans show
only markup and emphasis. Each such `//` adds 0.7 s to the length estimate and the fit meter,
without a visible pause.

**Minimal fix.** `countPauses = markSpans(text).filter((s) => s.kind === 'pause').length`, or skip
matches inside emphasis in the same way as `markSpans`.

### 7. Best-take double tap (low)

**Code.** `toggleBest` uses the `isBest` prop, which is stale until the reload finishes, and it
has no single-flight guard. Two quick taps both call `setBest(id, true)`.

**Reproduction.** Take screen → double-tap "Mark as best take" quickly. The user expects it off
(two toggles), but it stays on.

**Minimal fix.** Wrap the handler in `useSingleFlight()` (as the other take actions are), or keep
an optimistic local `best` state and toggle that.

## Checked and fine

- **Migration 5** (`is_best`, `note`). Both `ALTER TABLE` statements run in one transaction with
  `user_version`, and `ROLLBACK` runs on failure. `is_best` has `NOT NULL DEFAULT 0`, so existing
  rows read as not best. `toRecording` tolerates missing columns. `add` and orphan recovery insert
  without the new columns. Backups contain scripts only, so the private note never leaves the device.
- **`setBest` SQL.** Only takes of the same non-null script are cleared. A take without a script is
  compared with itself only.
- **Take note save.** `normalizeTakeNote` collapses whitespace and caps at 280 characters. Blur and
  end-editing both fire, but `saved.current` is set before the await, so only one write happens.
  The note is also saved on background and on unmount. After a failed write the state is
  "unknown", so the next save retries. Order is kept because expo-sqlite runs statements in order.
  A save after Delete updates no row.
- **Recordings.** The new `muxAudio` guard rejects outputs inside the recordings folder. Both
  callers (`finalizeTake`, `restoreTakeAudio`) write to `cache/scratch`, and the self-test writes
  to `cache/selftest`. `pickScriptFile` and `pickBackupText` delete only the picker's cache copy
  (`copyToCacheDirectory: true`). Nothing new deletes a recording.
- **File import.** Strict UTF-8 and UTF-16 decoding with a BOM. Files with NUL bytes or invalid
  UTF-8 are rejected. Reading `MAX + 1` bytes works on both platforms (the native `read` returns
  what is available, checked in `expo-file-system`). The handle is closed and the copy deleted in
  `finally`. The 50 MB backup cap is checked before `text()`.
- **Templates.** In all seven languages every `[` and `]` pair is counted by `unfilledBlanks`, with
  no blank longer than 60 characters. No template or sample contains a reading mark by accident.
  Hebrew brackets are stored in logical order.
- **Marks.** Every character is kept, so offsets, layout and Voice Follow positions do not move.
  Tokens and word counts ignore `*` and `//`. Script-based caption correction cannot copy a mark
  into a caption (`preservePunctuation` copies only `.,!?;:…`). URLs and `///` are not pauses.
- **Hebrew numbers.** `עשרים וחמש` gives 25, `שנים עשר` gives 12, `אחת עשרה` gives 11, and
  `שנים` alone stays a word. Word counts and caption correction use `mergeNumbers: false`.
- **Analytics.** The new events (`script_created` sources, `firstExport` trigger,
  `review_prompt_requested`, upgrade-moment steps) carry no user content. The transport is a no-op
  unless both environment variables are set. Opting out clears the queue.
- **Review prompt and upgrade note.** The review prompt asks at most 3 times, at least 120 days
  apart, from the third export, and counts the ask before showing it. The upgrade note shows once,
  only for free users and only on the first export, with no rating prompt on the same export.
  Paywall restore with `null` shows "unavailable".
- **Settings.** `camera.safeZoneGuide` merges with the defaults for users upgrading.
- **Strings and accessibility.** All new visible strings go through `t()`; the self-test details are
  numbers in the hidden Diagnostics screen. Every new control has a role and a label (Pause, the
  Home record shortcut, the Bluetooth hint, the take note, the error screen, the templates). The
  safe-zone guide is hidden from assistive technology and ignores touches.

## Not covered

- **Native behavior.** Not checked: whether Android's picker offers `.md` files under `text/*`
  (some devices report `application/octet-stream`); whether iOS and Android emit
  `onSelectionChange` after a programmatic value change; the Bluetooth route check on real
  headsets; how TikTok and Reels lay out their buttons for RTL viewers.
- **Root ErrorBoundary retry.** Retry remounts the root layout and runs `useBootstrap` again,
  including orphan recovery and settings hydrate. If a render error ever hit during
  `finalizeTake`'s mux window, recovery could register the half-finished take next to the normal
  insert. No realistic trigger was found, so it is not listed as a finding. Whether "Go home"
  works with the navigator unmounted was not checked.
- **Voice Follow aligner.** The `newMatches` rule is covered by the unit tests and the benchmark
  harness. It was not re-derived here.
- **Machine-translated templates (es, pt, fr, de, ar).** Wording and quality were not reviewed;
  only their structure (blanks, marks) was checked.
