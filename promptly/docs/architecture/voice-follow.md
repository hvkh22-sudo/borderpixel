# Voice Follow

## Components (independently testable)
1. **Recognition** — `ExpoSpeechEngine` (continuous, interim results, on-device when supported,
   contextual strings from the script, auto-restart on session end).
2. **Alignment** — `ScriptAligner` (pure).
3. **Status / policy** — `VoiceFollowController` (silence → "listening", no progress while speaking
   → "lost", errors keep position).
4. **Scrolling** — `Teleprompter` maps `charOffset` → line → offset; glides with duration scaled by distance.

## Alignment algorithm
- Normalize: NFKD, strip marks, lowercase, drop apostrophes/hyphens, small number words → digits.
- Take the last 8 hypothesis words; search script window [cursor−40, cursor+80].
- Local alignment (Smith–Waterman), match score = 2 × similarity (≥ 0.7, edit-distance based; words
  ≤ 3 chars must match exactly), mismatch/gap −1. Best end cell = last matched script word, penalized
  for trailing unmatched spoken words and distance from cursor.
- Decision:
  - forward ≤ 6 words (+ newly spoken words): accept with ≥ 2 matches (1 at script start);
  - larger forward jump: ≥ 3 matches, ≥ 50% confidence, confirmed on two consecutive updates;
  - backward: ignored if ≤ 3 words or < 5 matches; otherwise confirmed twice;
  - "confirmed": the next update's target is within 3 words of the pending one, or after it by no
    more than the words spoken since plus 3 (the speaker read on; one final result per sentence);
  - a move back is never made when the same words match at least as well ahead of the cursor (a
    refrain read again after a skipped sentence): the copy ahead is taken as a forward move instead;
  - nothing nearby: search the rest of the script with a stricter threshold (skipped paragraphs),
    skipped outright when fewer than 4 tail words occur anywhere in the script.
  - "newly spoken words" only counts growth of the hypothesis; a revision to fewer words counts as 1.
- Words a speaker usually skips — one-line `(…)` and `[…]` spans up to 120 characters (stage
  directions, shot-list lines, unfilled blanks), bare links and emails — stay matchable (a spoken
  parenthetical is still followed word by word), but skipping them is free: the alignment's gap over
  them costs 0 and step sizes count only the other words. The script is finished at its last word
  outside such spans.
- Cost: script words are interned into a vocabulary; each spoken word's similarity to a vocabulary
  word is computed lazily once and cached (64 spoken words), and the DP keeps two rolling rows
  (see performance.md).
- Manual override (`setCursor`) and tap-to-resync always win.

## Tested scenarios (src/features/voice-follow/__tests__)
Exact reading (≤ 2 words lag, monotonic), first word, recognition errors, silence, repeated phrase
(no backward move), skipped sentence (jump after confirmation), coincidental far match ignored,
restart from earlier passage, repeated phrase in script (nearest copy ahead wins; a copy behind never wins on distance alone), empty inputs, Hebrew text,
noisy simulation with utterance resets, final-only bulk results, long-script performance, unread
stage directions / shot lists / links with a final result per sentence, a spoken parenthetical,
a skipped sentence or unread heading with one final result per sentence, a refrain repeated after a
skipped sentence (partials and finals).

## Not yet measured (device)
Recognition-to-scroll latency, accuracy by accent/noise/mic, battery, thermal, long sessions,
Bluetooth mics, other languages. Protocol: `docs/testing/test-plan.md` §3.
