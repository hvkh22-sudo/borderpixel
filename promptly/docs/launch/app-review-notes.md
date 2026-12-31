# App Review notes (DRAFT, updated 2026-12-30)

Paste the "Notes" block into App Store Connect → App Review Information → Notes. No demo account is
needed: the app has no sign-in. Fill in the contact fields with the founder's details.
`scripts/__tests__/appReviewNotes.test.js` checks the block: at most 4000 characters, every quoted UI
label exists in `src/localization/en.ts`, the free-take number equals `LIMITS.freeVoiceFollowSessions`,
and no claim the launch build does not back (burn-in, AI, opt-in analytics, the old "stays on" privacy wording).

## Notes (paste-ready, ≤ 4000 characters)

```
Camfident is a teleprompter camera for people who record talking-head videos. There is no account or
sign-in; recording, captions and export work offline on the device. It runs on iPhone and iPad.

HOW TO TEST (about 2 minutes)
1. Open the app, tap "Get started".
2. On Home tap "Try a sample script", then "Open camera". Allow Camera and Microphone.
3. Tap the red button to record for 10–15 seconds while the script scrolls (Timed mode), tap again to
   stop. The take opens.
4. Tap "Add captions" → "Generate captions" (allow Speech Recognition). Captions are made on the device.
5. Tap "Export" → "Save to Photos" (allow adding photos) or "Share video". The captions are shared as a
   separate subtitle file with "Share captions (.srt)".
The teleprompter text is shown on screen only; it is never recorded into the video.
On iPad the camera is not available while another app shares the screen (Split View, Slide Over,
Stage Manager), so keep the app full screen while recording.

OTHER WAYS TO START A SCRIPT
Home → "Create a video" offers: write from scratch, paste, start from a template, or import a .txt/.md
file (from Files). Templates contain [blanks] in square brackets to fill in.

VOICE FOLLOW
Home → the red camera button next to the sample script (or "Try a sample script" if there is none)
→ on the "Set up" screen, under "Scrolling", choose "Voice Follow" → "Open camera" → tap the
red button and read the script aloud: after the countdown it moves as you speak. Free users get 10 Voice Follow takes, no purchase
or account needed; after that, Pro makes it unlimited. Voice Follow asks iOS for on-device speech
recognition; where the speech language has no on-device model, iOS may use Apple's speech service.

PERMISSIONS
Camera and Microphone when the camera opens; Speech Recognition when Voice Follow or captions are first
used; Photo Library (add only) when saving a video. Each prompt explains why.

PURCHASES
Pro Monthly and Pro Yearly (auto-renewing subscriptions) and Pro Lifetime (one-time, non-consumable).
Pro unlocks only unlimited Voice Follow in this build; everything else, including captions, the
subtitle file and export without a watermark, is free. The paywall shows price, period and renewal
terms next to the purchase button, with "Restore purchases", Terms of Use and Privacy Policy. It
opens from Settings (the gear on Home) → "Subscription" → "See Pro plans", or after the free Voice
Follow takes are used. If the App Store does not return the plans at once, tap "Try again" there.
"Restore purchases" is also on that Subscription screen.

PRIVACY
No account, no ads, no analytics. Scripts and videos are stored on the device (and in the user's own
device backups, if turned on). Purchases are linked to an anonymous purchase ID from our purchase
provider, shown in Settings → "Privacy & data" → "Anonymous purchase ID" so a user can quote it to
support. "Delete all my data" there deletes every script, take, caption and setting; it keeps the
count of free Voice Follow takes (so the trial can't start over) and the anonymous purchase ID.

DIAGNOSTICS
Tapping the version number in Settings 5 times opens a support screen with device facts, a media
self-test on a built-in test clip and a copyable report without scripts, recordings or transcripts.
It unlocks no paid feature.
```

## Before pasting, check
- The listed products match App Store Connect exactly (product ids, no AI credit pack while AI is off).
- Burn-in is off in every store build (eas.json `testflight`, `play`, `production`; guarded by
  `scripts/__tests__/releaseProfiles.test.js`), so the Export screen offers the SRT file. Make sure no
  store text promises burn-in: `node scripts/storeClaims.js --site` checks every release profile.
- If the AI Studio ships enabled, add a paragraph about it (what is sent, to whom, consent screen) and
  list the AI products; today the build hides every AI entry point when the AI service is not set.
- Screenshots: the store flow (`.maestro/11-store.yaml`) covers non-camera screens; camera screens need
  a phone.
