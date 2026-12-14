# Accessibility Nutrition Label answers: draft (iPhone and iPad)

**Status: DRAFT for the founder (B88). Nothing here is entered in App Store Connect.** Entering the
answers is the founder's step (F8). Written 2026-12-13 from the code, the unit tests and the CI
simulator runs; **no VoiceOver, Voice Control or device pass has been done** (QUALITY_CHECKLIST.md,
"Accessibility" row).

## How Apple asks

App Store Connect › the app › Accessibility asks, per device family (iPhone, iPad), which of these the
app supports: VoiceOver, Voice Control, Larger Text, Dark Interface, Differentiate Without Color Alone,
Sufficient Contrast, Reduced Motion, Captions, Audio Descriptions. Apple's guidance is to claim a
feature only when people can complete the app's **common tasks** with it. Answers can be changed later,
and an unchecked feature can be added once it is verified; an untrue claim cannot be taken back from
users who relied on it. So the rule used here: **anything without simulator or Maestro evidence is
"do not claim"**, and code-level work alone is not enough.

Common tasks used for every row: (1) write or paste a script, (2) set up and record a take with the
prompter (Timed and Voice Follow), (3) generate and edit captions, (4) save or share the take.

## Answers

| Feature | iPhone | iPad | Evidence | How verified | What is missing before claiming |
|---|---|---|---|---|---|
| VoiceOver | **Do not claim** | **Do not claim** | Labels, roles, states, live regions and custom actions on every screen (`docs/design/accessibility-audit.md`); unnamed-control check in Node (`src/app/__tests__/accessibility.test.tsx`, `unnamedControls()` in `testUtils.tsx`). Open prompter findings T1, T2, T5 in the audit. | Node render tests only. | A VoiceOver pass of tasks 1-4 on an iPhone and an iPad; fix T1 (prompter reading model) first. |
| Voice Control | **Do not claim** | **Do not claim** | Visible labels mostly match accessibility labels; icon buttons have names Voice Control can show ("Show names"). | Not tested at all. | A Voice Control pass of tasks 1-4; check that names like "Close" and "Record" are unique per screen. |
| Larger Text | **Do not claim** | **Do not claim** | App text follows Dynamic Type up to **1.8×** (`MAX_FONT_SCALE`, `src/theme/tokens.ts`), and the prompter has its own size (18-64 pt, Prepare). CI large-text tours (flow 08, iOS `accessibility-extra-large`, Android font scale 1.3) with screenshots reviewed (QUALITY_CHECKLIST.md "Large text": runs 361da6e, 0a052f3, 6aaa1bf, 2d68e2f). Paywall purchase area scrolls at large sizes (B86, `src/app/__tests__/paywallLargeText.test.tsx`). | Simulator and emulator screenshots; Node render tests. | Apple's bar is text enlarged to at least 200 %; the app caps at 180 %. Raise the cap (or confirm it meets Apple's bar some other way), then a tour at the largest size (AX5) on iPhone and iPad with the record screen. |
| Dark Interface | **Claim candidate** | **Do not claim yet** | Full dark theme (`darkColors`), follows the system or a setting (Settings › Appearance). CI dark tours on the iOS simulator and Android emulator; screenshots reviewed 2026-10-23 (QUALITY_CHECKLIST.md "Dark mode"). The record screen is dark by design (camera with a dark prompter). | Simulator screenshots (iPhone); iPad tour screenshots are taken in light mode only. | iPhone: look at the dark tour screenshots of the newest green `ios-e2e` run before entering. iPad: a dark iPad tour. |
| Differentiate Without Color Alone | **Do not claim** | **Do not claim** | Status uses text and icons as well as colour (Voice Follow status text, Studio Compare underlines added words, reading marks bold and underlined, selected plans and chips have a radio icon or `selected` state). | Code review only. | A screenshot review in a greyscale filter (Settings › Accessibility › Display › Color Filters) of tasks 1-4; Studio Compare's removed words are colour plus strike-through. |
| Sufficient Contrast | **Do not claim** | **Do not claim** | Every theme text pair ≥ 4.5:1, icons and field outlines ≥ 3:1, both themes (`src/theme/__tests__/contrast.test.ts`, input outlines B84). | Unit test of tokens. | Text over the live camera depends on the scene (record-screen footnotes, B85; prompter marks T4 in the audit). Claim after B85 lands and a CI screenshot review of the record screen. |
| Reduced Motion | **Do not claim** | **Do not claim** | Sheets fade instead of sliding (`Sheet.tsx`, `useReducedMotion`); prompter jumps and catch-up are instant (`Teleprompter.tsx:217,231,242`); native transitions follow the OS. Timed scrolling keeps moving (it is the task). | Code review only. | A simulator or device run with Reduce Motion on (no Maestro flow sets it today). |
| Captions | **Do not claim** (founder decision) | **Do not claim** (founder decision) | The app ships no video or audio of its own. It generates captions for the user's own takes (on-device speech recognition) and exports them as SRT. | Captions flow 04 on the Android emulator (gating); iOS simulator has no camera. | Apple's item is about captions for the app's time-based media. Whether caption generation for user videos counts is a question for the founder; if answered yes, it still needs an iOS run of the captions flow on a phone. |
| Audio Descriptions | **Do not claim** | **Do not claim** | No app-provided video content. | n/a | Not applicable. |

## Notes for the founder

- Claiming nothing is allowed and honest; the label shows "No accessibility features indicated" until
  features are added. The fastest real claims are Dark Interface (iPhone) after one screenshot check,
  then Sufficient Contrast after B85.
- Each "Do not claim" row lists the one check that would change it. None needs new code except Larger
  Text (the 1.8× cap) and VoiceOver (T1, T2 in the audit).
- Keep this file in step with `docs/design/accessibility-audit.md` and QUALITY_CHECKLIST.md: when a row
  changes, cite the run ID or the device and date.
