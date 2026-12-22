# Launch funnel: steps and events

Status 2026-12-13. **No analytics provider is configured** (choosing one changes the privacy labels and
needs founder approval), so none of these events leave the phone today: `track()` goes to a sink that
only logs in development builds, and the Settings toggle stays hidden while no provider exists (B7).
This page is the spec for the day a provider is approved.

Source of truth: the `AnalyticsEvent` union and `FUNNEL_EVENTS` in `src/services/analytics.ts`.
Tests: `src/services/__tests__/analytics.test.ts` fails when a funnel event is no longer emitted in
`src`, when this page does not name one, or when an event field is typed `string` (free text).

## Privacy rules (apply to every event)
- Enums, booleans, counts and durations only. Never script text, titles, transcripts, captions, audio,
  video, file names, purchase IDs, e-mail or any other personal data.
- Opted out until settings load; off when the user turns analytics off.
- One event per user action (a double tap, a re-render or a screen remount must not repeat it).

## Funnel steps

| # | Step | Event(s) | Fields | Emitted at |
|---|---|---|---|---|
| 1 | App opened | `app_open` | none | `useBootstrap` after start-up |
| 2 | Onboarding finished | `onboarding_completed` | none | `onboarding.tsx` |
| 3 | First script | `script_created`; `first_run_step` (`script_created`) | `source`: blank, paste, file, template, ai, sample, library | create, templates, Home sample, studio, the Library + button |
| 4 | Permissions | `permission_result` | `permission`: camera, microphone, speech, photos; `granted` | record permission gate, `ensureSpeechPermission`, export to Photos. Only after a system prompt the app showed, never when already granted |
| 5 | First take | `recording_started`, `recording_completed`; `first_run_step` (`take_recorded`) | `mode`: manual, timed, voice; `durationSec` | record screen |
| 6 | Voice Follow trial | `voice_follow_started`, `voice_follow_trial_used` | `remaining` free takes after this one | `useVoiceFollow`; record screen for a free user's Voice Follow take (never for Pro) |
| 7 | Voice Follow gate | `voice_follow_gate_hit` | `screen`: prepare, record | a free user with no free takes left picks Voice Follow (prepare) or presses Record in Voice Follow (record) |
| 8 | Export | `export_completed`; `first_run_step` (`exported`) | `kind`: video, srt; `captions`; `destination`: photos, share | export screen |
| 9 | Paywall seen | `paywall_viewed` | `trigger`: voiceFollow, firstExport, general (old `captionStyle` / `captionWordHighlight` links are tracked as general) | paywall mount |
| 10 | Paywall closed without buying | `paywall_dismissed` | `trigger` | paywall unmount, unless a purchase, a restore that found Pro, or Pro arriving while it was open closed it. Closed while a purchase or restore was running: sent once that call ends without Pro (cancelled, pending, not_allowed, error, nothing found), never when it ends in Pro |
| 11 | Purchase | `purchase_started`, `purchase_failed`, `purchase_completed` | `product`: monthly, annual, lifetime; `reason`: cancelled, pending, not_allowed (in-app purchases turned off on the device), error | paywall. A `pending` or `error` attempt (not `cancelled` or `not_allowed`) whose Pro arrives later (Ask to Buy approved, receipt posted late) while the paywall is open also sends `purchase_completed` for that plan, once, so it can follow a `purchase_failed`; Pro that arrives without such an attempt (another device) sends no purchase event |
| 12 | Restore | `purchase_restored` | `found` | paywall, Settings › Subscription |

Supporting events outside the funnel table: `first_run_step` dismissals and the upgrade moment
(`upgrade_moment_shown/opened/dismissed`), `recording_failed`, `voice_follow_failed`,
`captions_generated`, `captions_failed`, `ai_request`, `ai_output_reported` (AI is off at launch),
`review_prompt_requested`.

## Questions the funnel answers
- Open → first script → first take → first export: where do new users stop?
- Camera, microphone, speech and Photos: how often is each prompt refused?
- Voice Follow: how many free takes are used before the gate, how many users reach the gate, and how
  many of those see the paywall and buy (`voice_follow_gate_hit` → `paywall_viewed` with trigger
  `voiceFollow` → `purchase_completed`)?
- Paywall: viewed vs. dismissed vs. purchased, per trigger.
- Export: Photos vs. share, video vs. SRT.

## Not measured (on purpose)
- Anything about content: what was written, said or recorded.
- Revenue amounts and renewals: RevenueCat's dashboard reports those from the store.

## Not tested
- No provider exists, so no event has been seen in a dashboard. The events are unit-tested only
  (screen tests assert each one fires once per action with enum fields).
