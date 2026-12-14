# Feature parity check: Promptly vs 8 competitors (2026-12-08)

This is a **desk refresh**. No new web research was done tonight. The competitor evidence is the
2026-12-05 scan (`2026-12-competitor-scan.md`) and the 2026-10-20 matrix (`competitor-matrix.md`);
read their method sections for the source labels. Those scans are three days and seven weeks old.

What is new is the Promptly column: the features built on the night of 2026-12-08 (items 1–10 of
`docs/plans/2026-12-08-night.md`).

Legend:
- **✓** a source in those files says the app has it;
- **✗** a source says it does not;
- **?** no source either way (not verified);
- **P** Promptly has it in code and unit/screen tests. **None of the Promptly features below has been
  tested on a phone.**

## The 8 apps compared

1. Teleprompter for Video (Norton Five)
2. Teleprompter / Teleprompter Pro (Teleprompter Apps Ltd)
3. BIGVU
4. PromptSmart Pro
5. CapCut teleprompter
6. Instagram camera / Edits teleprompter
7. Teleprompter.com
8. The 2025–26 AI-teleprompter cluster: Cue, Teleprompter for Reels, Prompty, VoicePrompter and
   others. One column; the cell names which app.

## Matrix

| Feature | Promptly | 1 Norton Five | 2 Tp Apps Ltd | 3 BIGVU | 4 PromptSmart | 5 CapCut | 6 Instagram | 7 Teleprompter.com | 8 New entrants |
|---|---|---|---|---|---|---|---|---|---|
| Voice-follow scrolling | P (EN, HE + speech locales) | ✓ | ? | ? | ✓ (EN only in Pro) | ✗ | ✗ (not documented) | ✓ VoiceGlide | ✓ most |
| Hebrew UI and RTL scripts | P | ? | ? | ? | ? | ? | ? | ✓ RTL (Hebrew not named) | ? |
| Hebrew number words in voice-follow ("עשרים וחמש" = 25) | P | ? | ? | ? | ? | ✗ | ✗ | ? | ? |
| Tap a line to start or resync there | P (now explained in the first-take tip) | ? | ? | ? | ? | ? | ? | ✓ jump-to-spoken-word setting | ✓ VoicePrompter tap-to-jump |
| Bluetooth audio warning before voice-follow | P | ? | ? | ? | Advice only: developer says "NO Bluetooth" | ✗ | ✗ | Bluetooth mic selectable (the opposite approach) | ? |
| Import a script from a file | P (.txt, .md; UTF-8/UTF-16) | ? | ✓ Word, PDF, txt, rtf (5 free) | ? | ✓ (sync, Extended plan) | ✗ | ✗ | ✓ Drive / Dropbox / iCloud sync | ? |
| Script templates without AI | P (8 structures, EN + HE) | ? | ? | ? | ? | ? | ✗ | ? | ? |
| Pause and emphasis marks | P (`//`, `*word*`) | ? | ? | ? | ? | ✗ | ✗ | ? | ? |
| Platform safe-zone guide | P (approximate union, preview only) | ? | ? | ? | ? | ? | n/a (inside the app) | ? | ✓ Teleprompter for Reels |
| "Fits 15/30/60/90 s" meter | P | Free tier counts characters (750) | ? | ? | ? | ? | ? | ✓ fixed-time mode (a different idea) | ? |
| Best take and note per take | P | ? | ? | ? | ? | ? | ? | ? | ✓ Cue: "merge best takes" |
| One tap from Home to recording | P | ? | ? | ? | ? | ✓ (camera-first app) | ✓ (camera-first app) | ? | ? |
| On-device captions, burned in | P (Android extract; iOS on-device recogniser) | ✓ from timings; burn-in ? | ? | ✓ upload, subscribers only | ? | ✓ | ✓ Edits | ✓ from script | ✓ several |
| Remote control | P (Bluetooth page-turner, keyboard) | ✓ incl. Apple Watch, pedal | ? | ? | ✓ Extended | ✗ | ✗ | ? | ? |
| No watermark on free exports | P | ✓ (≤750 chars) | ✓ | ✗ watermark | n/a (paid) | ? | ✓ | ✗ watermark | ? |

## What Promptly still lacks (observed elsewhere)

None of these has been started. Each one is a scope decision for the founder (approval boundary:
material scope change):

- **Floating prompter over other apps** (Norton Five Premium, VoicePrompter). This needs an Android
  overlay permission and has no iOS equivalent. It is a large change.
- **Cloud script sync** (Teleprompter.com, PromptSmart Extended). It would need an account and a server
  (spend and privacy review).
- **Word / PDF import** (Teleprompter Apps Ltd). Tonight's import takes .txt and .md only. .docx is a zip
  of XML and could be parsed on the device. PDF text extraction on the device is harder.
- **AI eye-contact correction** (BIGVU AI Pro, Captions, Norton Five). This is server-side video
  processing: cost and privacy.
- **Shoot in sections, then merge the best takes** (Cue). Tonight's "best take" is the first half of
  this. Merging needs a native concat step.
- **Gaze nudge back to the lens** (Prompty, on the device). It would need face tracking.
- **Vertical and horizontal versions in one take** (Creator Cam). This is a different camera pipeline.
- ~~**SRT export.**~~ **Shipped** (re-checked 2026-12-13, B91): the export screen shares the captions as an
  .srt file (`export-share-srt` in `src/app/export/[id].tsx`, flow 05), free for everyone, and it is the
  1.0 build's only captions export (burn-in is off in the store build). No gate in `entitlements.ts`
  covers it.

## Where Promptly is ahead (claims to verify on a device before marketing)

- Hebrew end to end: UI, RTL scripts, voice-follow including spoken number words, Hebrew templates
  and Hebrew captions. No competitor names Hebrew in the sources found.
- Honest Bluetooth handling: a warning before the take, not silent drift. PromptSmart's own developer
  advises against Bluetooth.
- Free exports have no watermark (BIGVU and Teleprompter.com watermark theirs).

Marketing must not claim any of these until they are tested on phones (QUALITY_CHECKLIST.md).
