# Privacy statements vs. code (2026-12-10)

A consistency check, not legal advice. One agent mapped every data flow in the app and the Worker
(26 flows, with file:line evidence). A second compared them with every privacy statement. A third
re-checked each mismatch independently. 13 of 19 mismatches were confirmed; the 6 rejected ones were
misquotes or were already covered elsewhere in the same document.

Status key: **Fixed in code** = the code now does what the text says. **Doc fixed** = internal draft
corrected. **Founder** = public or in-app wording (a legal representation), so it waits for approval.

## Fixed now

| # | Mismatch | What changed |
|---|---|---|
| 1 | Policy: "short-lived per-IP-address counters (daily)". Code: the last day's counter of an IP that never returned was kept for ever (pruning ran only on the next write). | **Fixed in code** (bec38da): a Durable Object alarm after UTC midnight deletes every earlier day counter. Server tests 82/82. Only matters when AI is on. |
| 5 | Privacy screen: "Promptly requests on-device processing where available". Voice Follow asked based on the phone's *default* language, not the script's language. | **Fixed in code** on iOS: always asks; the speech library applies it only when the chosen language has an on-device model. Android unchanged (its check is language-independent, and forcing it fails without the offline model). **Not tested on a device.** |
| 10 | Data-safety draft tied "nothing reaches the Worker" to the server switch `AI_ENABLED`. | **Doc fixed**: the client build is what matters (no `EXPO_PUBLIC_AI_BASE_URL` in the store profiles). |
| 11 | Label/data-safety drafts and compliance item C3 still listed "no consent step" and "no report button" as gaps. | **Doc fixed**: both exist in `src/app/studio.tsx`. |

## Waiting for the founder (proposed wording)

| # | Where | Today | Problem | Proposed |
|---|---|---|---|---|
| 0 | Store listing (all languages), Hebrew site, onboarding | "No account needed. Your scripts and videos stay on your phone." | Not true when AI Script Studio is used (the script goes to our server and Anthropic), and Voice Follow passes up to 100 words from the script to Apple's/Google's recognizer when it works online. | "No account needed. Your videos stay on your phone." Mention scripts only with the exceptions, e.g. "Scripts stay on your phone unless you use AI Script Studio." |
| 6 | Privacy screen, policy item 3, site | "Voice Follow and captions use your device's speech recognition…" | Does not say that words from the script are sent with the audio when recognition is online. | Add: "To help recognition, Voice Follow also gives the recognizer words from your script." |
| 7 | Privacy screen, sites (EN/HE), Hebrew FAQ | "AI Script Studio sends only the text you submit" | Also sent: the anonymous purchase ID and a device-integrity check; the edit tools send the whole saved script. | "AI Script Studio sends your script or the text you enter, plus an anonymous purchase ID and a device check, only when you tap an AI action." Same idea on the consent card. |
| 8 | Policy item 4, site | Names Cloudflare and Anthropic only | When AI is on, the Worker also checks the device with Apple App Attest / Google Play Integrity and checks the plan with RevenueCat. | Add one sentence naming those checks. |
| 3 | Policy item 1, site | "Delete everything in Settings › Privacy & data › Delete all." | By design, Delete all keeps the free Voice Follow trial counter (so the trial can't be reset) and the anonymous purchase ID. | "Delete all removes your scripts, recordings, captions and settings. It keeps the free-trial counter and the anonymous purchase ID." |
| 2 | Policy item 4, site | "our server keeps request counters linked to your anonymous purchase ID" | No retention period: monthly and lifetime counters never expire, attestation keys 400 days. Play's deletion answer "Yes" needs a real procedure (the drafts already note this gap). | State retention per item and how to request deletion, and build that procedure before answering "Yes" in Play Console. |
| 4 | Privacy screen, site | "stored only on this device" | Phone backups (iCloud, Google) can include app data. Android backup is on by default. | Either add "…and in your phone's backups, if you use them", or turn Android backup off / exclude recordings (already on the founder's list). |
| 9 | `app.json` privacy manifest vs. planned App Store answers | The manifest declares the two AI data types; the planned answers for the AI-off launch build leave them out. | Apple expects the two to agree. | Either remove the two AI entries for the AI-off build or declare them in App Store Connect too. Safer: declare them. |
| 12 | Site vs. draft | The site states Anthropic's 30-day retention as fact; the draft still says "[confirm current Anthropic terms]". | The two disagree, and the figure is unverified (one source says 7 days). | Confirm Anthropic's current API terms, then update the site and the draft together with a new date. |

Rejected after the second check (for the record): analytics wording (off by default, stated), the
"not linked" AI row (the Worker stores no text), the fraud-prevention purpose (covered by "App
functionality" on iOS), the RevenueCat contact wording, the on-device captions claim (the guard is
active in shipped builds), and the Apple server-recognition row (covered in §1 of the label draft).

Full agent output (with file:line evidence for every flow) was reviewed in the session; it is not
committed because it repeats this table.
