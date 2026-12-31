# Age rating — draft answers (2026-11-28, updated 2026-12-25)

Draft for the founder to confirm in App Store Connect (App Information → Age Rating) and in Play
Console (Policy → App content → Content rating, IARC questionnaire). The answers describe the build as
it is today: **AI service off** (`AI_ENABLED` false), no accounts, no ads, no web browser, no chat.
Re-check before a build that turns the AI service on.

## What the app contains (facts the answers rest on)
- Content shown in the app is only what the user types or imports (their own scripts) and their own
  recordings. Nothing is shared with other users; there is no feed, profile, comments or messaging.
- Links out: Terms, Privacy and Support pages (open in the system browser). No in-app web browsing.
- No ads, no gambling, no contests, no location sharing, no purchases of physical goods.
- In-app purchases: Pro subscriptions and a lifetime unlock (RevenueCat / App Store).
- Speech recognition and on-device captions process the user's own voice.

## App Store Connect questionnaire (draft)
| Question area | Answer | Note |
|---|---|---|
| Violence (cartoon / realistic / prolonged / graphic) | None | |
| Sexual content or nudity | None | |
| Profanity or crude humor | None | |
| Alcohol, tobacco, drug use or references | None | |
| Mature or suggestive themes | None | |
| Horror / fear themes | None | |
| Medical or treatment information | None | |
| Simulated gambling / contests | None | |
| Unrestricted web access | No | Only fixed links to our own pages |
| User-generated content shared with others | No | Scripts and videos stay on the device unless the user exports them through the system share sheet |
| Messaging or chat | No | |
| Advertising | No | |
| Parental controls / age assurance | No | Decided 2026-12-30. Apple describes age assurance as checking that a person meets the age requirement for some content, and names the Declared Age Range API as one way. Camfident calls that API only where a law requires asking (`age-signal.md`); it has no age requirement and holds nothing back. If the form asks whether the API is used at all, answer Yes |
| Gun or weapon references | None | |
| Location sharing (new, November 2026) | No | |
| Dating (new, November 2026) | No | |
| Social media (new, November 2026) | No | |
| Health or wellness topics (new, November 2026) | None / No | |
| Loot boxes (new, November 2026) | No | |

App Store Connect may word or group these questions differently; the answer for this app is None or No.

Expected result: the lowest age rating (4+). Apple computes the rating from the answers; this table
is a draft, not a representation made on the founder's behalf.

## Google Play (IARC) draft
- Category: Utility / productivity ("not a game").
- Violence, fear, sexuality, language, controlled substances, gambling: No.
- Users can interact or exchange content: **No** (no in-app sharing between users; export uses the
  system share sheet, which is outside the app).
- Shares user location: No. Digital purchases: **Yes** (subscriptions, lifetime).
- Unrestricted internet: No.

Expected result: Everyone / PEGI 3 / USK 0 (Play shows the per-region result after the questionnaire).

## If the AI service is turned on later
AI Script Studio generates text from the user's prompt. Re-open both questionnaires for that build
(they change over time and may ask about generated content), answer for what it actually does, and
check that the server's content handling (`server/`) matches what is declared.
