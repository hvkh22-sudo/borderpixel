# Age range request (2026-12-30)

Research, not legal advice. Statute texts could not be opened from here; the dates come from Apple's page, a
California legislative analysis and law-firm summaries.

## Why it is in 1.0.0
| Place | State on 2026-12-30 |
|---|---|
| California, AB 1043 (amended by AB 1856) | Applies from 2027-01-01. A developer asks for an age signal when the app is downloaded and launched. No exemption found for small developers or for a 4+ rating. Up to $2,500 (negligent) or $7,500 (intentional) per affected child; only the Attorney General sues. AB 1856 also forbids asking when no law requires it. |
| Texas, SB 2420 | In force while an appeal is pending. |
| Brazil | Apple shares age ranges there through the same API. |
| Alabama, Utah, Louisiana | Not enforced yet; look again before May 2027. |

Apple: https://developer.apple.com/support/age-assurance/. It says App Review does not change.

## What the app does
`src/services/ageSignal.ts`, called from `src/app/_layout.tsx` once the first screen is ready:
1. Asks iOS whether this user is covered (`isEligibleForAgeFeatures`, iOS 26.2 and later). If not, nothing
   happens, and the next launch checks again. This is also how the app avoids asking where no law requires it.
2. If covered, requests the range with the limits 13, 16 and 18. iOS may show its own sheet.
3. Drops the answer. Only "asked" is stored, after an answer or a refusal. A failure is retried at the next launch.

The app is the same for every age: no ads, no accounts, no contact between users. Purchases follow Apple's own
family approval. Below iOS 26.2 the package would report a made-up adult, so the app does not ask there.

## Before the first signing (founder, about 3 minutes)
Expo's signing tool does not know this capability: it skips it, and does not turn it off when it is on. Without
it on the App ID, signing is expected to fail. So, once, before the "credentials" run:
1. developer.apple.com › Account › Certificates, Identifiers & Profiles › Identifiers › **+** › App IDs › App.
2. Description `Camfident`; Bundle ID **Explicit**: `com.borderpixel.teleprompter`.
3. Under Capabilities tick **Declared Age Range**. Leave the rest as it is.
4. Continue, then Register. This also shows whether the id is free.

If the App ID already exists, open it, tick the capability and save. A signing profile made before that has to
be created again.

## Not covered
- **Not tested on a device.** Unit tests only. The Sandbox can simulate age ranges from iOS 26.2; an adult
  account in Israel will normally see nothing.
- A later "significant change" of the app (turning AI on, a higher age rating) may need Apple's
  significant-change request in Texas. Check before such a release.
- Android: the package is left out of Android builds. Google Play has its own service; look at it before the
  Android release.
- What knowing that a user is under 13 requires in other laws is a question for a lawyer.
