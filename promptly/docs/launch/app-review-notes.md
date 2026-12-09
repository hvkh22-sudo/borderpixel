# App Review notes (DRAFT, updated 2026-12-09)

Paste the "Notes" block into App Store Connect → App Review Information → Notes. No demo account is
needed: the app has no sign-in. Fill in the contact fields with the founder's details.

## Notes (paste-ready, ≤ 4000 characters)

```
Promptly is a teleprompter camera for people who record talking-head videos. There is no account or
sign-in; everything works offline on the device.

HOW TO TEST (about 2 minutes)
1. Open the app, tap "Get started".
2. On Home tap "Try a sample script", then "Open camera". Allow Camera and Microphone.
3. Tap the red button to record for 10–15 seconds while the script scrolls (Timed mode), tap again to
   stop. The take opens.
4. Tap "Add captions" → "Generate captions" (allow Speech Recognition). Captions are made on the device.
5. Tap "Export" → "Save to Photos" (allow adding photos) or "Share video".
The teleprompter text is shown on screen only; it is never recorded into the video.

OTHER WAYS TO START A SCRIPT
Home → "Create a video" offers: write from scratch, paste, start from a template, or import a .txt/.md
file (from Files). Templates contain [blanks] in square brackets to fill in.

VOICE FOLLOW
On the setup screen choose "Voice Follow": the script moves as you speak. Free users get a few Voice
Follow takes; Pro makes it unlimited.

PERMISSIONS
Camera and Microphone when the camera opens; Speech Recognition when Voice Follow or captions are first
used; Photo Library (add only) when saving a video. Each prompt explains why.

PURCHASES
Pro Monthly and Pro Annual (auto-renewing subscriptions) and Pro Lifetime (one-time, non-consumable).
The paywall shows price, period and renewal terms next to the purchase button, with Restore Purchases,
Terms of Use and Privacy Policy. The paywall opens from Settings → Subscription → "See Pro plans".

PRIVACY
No account, no ads, no tracking. Scripts and videos stay on the device. Analytics are off unless the
user turns them on in Settings → Privacy. Settings → Privacy → "Delete all my data" removes everything
the app stored on the device.
```

## Before pasting, check
- The listed products match App Store Connect exactly (product ids, no AI credit pack while AI is off).
- Burn-in: if the submitted build has caption burn-in off (`EXPO_PUBLIC_FLAG_BURN_IN` not "on"), the
  Export screen offers the SRT file instead; make sure the store description does not promise burn-in
  (`node scripts/storeClaims.js production --site`).
- If the AI Studio ships enabled, add a paragraph about it (what is sent, to whom, consent screen) and
  list the AI products; today the build hides every AI entry point when the AI service is not set.
- Screenshots: the store flow (`.maestro/11-store.yaml`) covers non-camera screens; camera screens need
  a phone.
