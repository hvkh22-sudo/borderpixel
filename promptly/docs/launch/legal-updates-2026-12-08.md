# Privacy policy and terms: proposed updates for lawyer review (2026-12-08)

**Status: proposal only. Nothing on the live pages was changed.** The published texts are
`apps/promptly/privacy/index.html` and `apps/promptly/terms/index.html` (both "Last updated:
October 20, 2026"). Legal wording is the founder's and a lawyer's decision. This file lists what
changed in the app since then, whether the pages still match, suggested wording, and questions for
the lawyer.

## 1. What changed in the app (night of 2026-12-08) and whether the pages still match

| Change | Data involved | Still accurate? | Suggested action |
|---|---|---|---|
| Import a script from a .txt/.md file | Only the file the user picks; read on the device, a temporary copy is deleted | Yes ("stored on your device") | Optional sentence in "Data stored on your device" (below) |
| Best take + private note per take | Stored on the device with the recording | Yes | Mention notes in the list of on-device data |
| Store rating prompt (after the 3rd video saved to Photos, ≤ 3 times, ≥ 120 days apart) | The OS shows Apple's / Google's own dialog; the app never sees the rating | Yes, but not mentioned | Optional sentence (below) |
| Bluetooth headphones hint before a Voice Follow take | Reads the current audio route on the device; nothing stored or sent; no Bluetooth permission | Yes | None needed |
| Analytics transport (batching HTTP sender) | Same anonymous events as today, plus app version, platform and a random per-launch session id | Yes **while no provider is configured** (today: none) | When a provider is chosen, the "Usage statistics" section must name it (see §3) |
| UI in Spanish, Brazilian Portuguese, French, German, Arabic | None | n/a | Question 4 below (translated legal pages) |
| Upgrade note after the first export | None (local flag) | Yes | None |

No new processor receives user content. The AI Script Studio is still off (`AI_ENABLED=false`).

## 2. Suggested wording (privacy policy)

**"Data stored on your device"**: replace the first sentence with:

> Scripts and their earlier versions, recordings, notes you add to recordings, captions, app
> settings and simple usage counters (for example, how many free Voice Follow takes you have used)
> are stored only on your device. When you import a script from a file, Promptly reads only the
> file you choose and keeps its text on your device.

**New short section "Ratings"** (after "Purchases"):

> Promptly may occasionally ask Apple or Google to show their rating dialog after you export a
> video. Apple and Google handle any rating or review under their own terms; Promptly does not
> receive your rating.

## 3. When an analytics provider is enabled (not yet; needs founder approval)

The comparison in `docs/business/analytics-providers-2026-12-08.md` proposes PostHog Cloud EU. If
approved, the "Usage statistics" section needs, at minimum:

- the provider's name and region (for example "PostHog, hosted in the EU");
- what is sent: event names and a few numbers (durations, word counts, error codes), app version,
  platform, and a random identifier that changes every time the app starts;
- that the provider sees the device's IP address when events arrive, and whether it is stored or
  used for location (the comparison marks this "not verified" for every provider);
- retention (1 year on the PostHog free plan, per the comparison; verify);
- that statistics stay off unless the user turns them on, and stop when turned off.

The store labels change too: iOS App Privacy "Usage Data → Product Interaction" (not linked, not
tracking, Analytics) and Android Data safety "App interactions (optional, Analytics)". See
`docs/launch/app-privacy-ios.md` and `docs/launch/data-safety-android.md`.

## 4. Questions for the lawyer

1. **Rating prompt:** is a sentence about the OS rating dialog needed at all, or is it covered by
   the platforms' own terms?
2. **Session id:** a random id that changes every launch and is not stored. Is it "personal data"
   under GDPR when sent with the IP address to an analytics provider, and does opt-in consent in
   Settings meet the requirement (no separate banner)?
3. **IP address at the analytics provider:** what must the policy say if the provider's handling of
   IP addresses cannot be confirmed before launch?
4. **Translated pages:** the app UI now ships in seven languages. Must the privacy policy and terms
   be offered in each UI language (EU consumer law, Israeli law, Quebec for French), or is English
   plus Hebrew enough? If translated, which version prevails?
5. **Lifetime purchase wording** ("all current and future Pro features that run on your device,
   permanently"): acceptable as worded, or should "for as long as the app is offered" be added?
6. **Contact:** the pages list a personal email and the owner's full name. Is a business contact
   (and, for the EU, a representative) required before launch?
7. **Children:** "not directed to children under 13". Should this be 16 for the EU (GDPR consent
   age varies by country)? The store age ratings are in `docs/launch/age-rating.md`.

## 5. Not changed and still to verify

- The claim that Anthropic retains AI inputs for up to 30 days and does not train on them must be
  re-checked against the commercial terms before the AI Studio is turned on.
- "Promptly requests on-device processing where it is available": unchanged; true by design, not
  verified per language on devices.

## 6. Changes of 2026-12-25 (on `main` since 2026-12-27, approved by the founder)

`apps/promptly/privacy/index.html` is now dated December 25, 2026. This replaces the dates in the
header above. Added for guideline 5.1.1(i): who receives data and that they must protect it at least
as well as the policy; RevenueCat keeps the purchase record until a deletion request; support e-mails
are kept until a deletion request; both are deleted within 30 days. Added a section for the EU, the UK
and similar places, a clearer statement of when speech audio leaves the phone, and two facts: support
e-mails reach a mailbox at Google, and the RevenueCat software sends the IDFV on iPhone and iPad
(`app-privacy-ios.md`, note D). The store privacy answers (`app-privacy-ios.md`,
`data-safety-android.md`) do not change.

To confirm before publishing:

- The terms of RevenueCat, Apple and Google (and Cloudflare's and Anthropic's before AI is on) support
  the "at least as well" sentence, and processing in the United States is described correctly.
- Keeping support e-mails until a deletion request is the intended practice. The 30-day promise then
  also covers the mailbox.
- Questions 4 and 6 in §4 (translated pages, business contact and EU representative) are still open.
