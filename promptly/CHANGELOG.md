# Changelog

All notable changes to Promptly (working name) are listed here. Versions follow the store version
in `app.json`. Dates are release dates; an unreleased version has none.

## [1.0.0] — unreleased

First release, iOS and Android.

> **Verification state.** Everything below is implemented and covered by unit, render and
> emulator/simulator tests. **Nothing has run on a real phone yet.** Camera, microphone, Voice
> Follow on real speech, captions on real speech, caption burn-in on iOS, export to Photos/Gallery
> and purchases are unverified until the first device test (`docs/testing/iphone-first-test-he.md`,
> `docs/testing/device-smoke-25min-he.md`). See `QUALITY_CHECKLIST.md`.

### Scripts
- Script library with folders, favorites, search, sorting, and delete with undo.
- Editor with autosave, undo/redo and version history.
- New script by writing, pasting, importing a `.txt` / `.md` file, or starting from one of 8
  templates with `[blanks]` to fill.
- Length meter for 15, 30, 60 and 90 second targets, and a counter of unfilled blanks.
- Reading marks: `//` for a pause and `*word*` for emphasis, styled in the teleprompter.
- Backup export and import (JSON), from Settings › Privacy & data.

### Teleprompter and recording
- Three scrolling modes: Manual, Timed, and Voice Follow (the script follows your speech, on device).
- Display settings: font size, text width, reading line, mirror, contrast.
- Learns your speaking rate for Timed mode.
- Recording presets: vertical (TikTok / Reels / Shorts), YouTube 16:9, 60 fps.
- Bluetooth or keyboard remote control.
- Countdown, timer, camera flip, microphone check before recording.
- Handles interruptions and low storage; recovers takes left behind if the app was closed.
- "Restore sound" for takes saved without audio.
- Optional platform safe-zone guide; Bluetooth headphones hint before a Voice Follow take.
- Best take marker and a private note per take.
- The teleprompter text is never part of the recording.

### Captions and export
- On-device captions from a take (long takes processed in parts on Android).
- Spelling corrected against the script.
- Caption editor: split, merge, retime, shift.
- Five styles; word highlight (Pro).
- SRT export, and captions burned into a video copy.
- Save to Photos / Gallery, or share.

### Plans
- Free tier, plus monthly, annual and lifetime Pro (prices not final).
- Restore purchases and a subscription screen.
- Free users get a limited number of Voice Follow trial takes.

### Languages and accessibility
- English and Hebrew, with full right-to-left layout.
- Spanish, Brazilian Portuguese, French, German and Arabic as machine-translated drafts, awaiting
  native review.
- Labels and roles on all controls, Dynamic Type limits, contrast tokens, a centered layout on
  iPad and in landscape.
- A friendly error screen ("Something went wrong") instead of a blank screen if a screen fails;
  saved scripts and takes are kept.

### Privacy
- Scripts, recordings and captions stay on the device.
- Analytics are off until a provider is approved; events never carry script text, transcripts,
  audio, video or personal data.
- "Delete all my data" in Settings.

### Not in 1.0.0
- AI Script Studio is built but **off** (`AI_ENABLED=false`); all AI entry points are hidden.
- Caption burn-in is switched off in the production build profile until it passes on a real iPhone
  (`EXPO_PUBLIC_FLAG_BURN_IN`). The store descriptions currently mention it, so either it is
  verified and switched on, or that line is removed before submission (`scripts/storeClaims.js`).
