# Two-week launch plan — Promptly (working name) — draft 2026-12-08

Draft for the founder. The name and prices are not final (placeholders: [APP_NAME],
[PRICE_MONTHLY], [PRICE_ANNUAL], [PRICE_LIFETIME]). Day 0 is the day store approval is received.
Every public post, store action, outreach message, paid ad or other spend is a founder action and
**needs founder approval**; this plan only proposes the order. AI Script Studio stays off for the
whole plan; nothing promotes it. If it is enabled later, re-answer the privacy/age-rating forms first.

Related: posts = `docs/marketing/video-scripts-30-2026-12-08.md` (numbers below, with claim gates
G1–G8); testers = `docs/launch/beta-kit-2026-12-08.md`; listing = `docs/launch/store-listing-draft.md`.

## Preconditions (before Day 0)
- Beta go/no-go passed: REC-02 (prompter not in video) and REC-03 (A/V sync) on iOS and Android, no
  open S1 bugs. Voice Follow claims limited to the phones and languages that passed.
- Final name, icon, prices and launch price set entered in RevenueCat and both stores — **needs founder approval**.
- Store submission (iOS + Play), set to **manual release** so the founder picks the launch day — **needs founder approval**.
- Support email: decided 2026-12-13, the founder's address (`src/services/config.ts:36` default); legal pages reachable (GitHub Pages serves `apps/promptly/` only after the branch is merged to `main`, see `submission-open-items.md`).
- Social handles reserved for the final name; 6+ videos pre-recorded whose gates have passed.

## Channels
| Channel | Use | Language |
|---|---|---|
| App's own TikTok / Instagram Reels / YouTube Shorts | one video a day from the 30 scripts | EN, HE |
| X / Threads (founder's build-in-public voice) | launch post, short progress notes, no metrics we don't have | EN, HE |
| Creator communities (Hebrew creator groups, creator subreddits, indie-maker forums) | one honest maker post per community, where self-promotion is allowed | EN, HE |
| Product Hunt | one launch day in week 2 | EN |
| Beta testers | first users, bug reports, honest (never incentivized) reviews | EN, HE |

Machine-translated UI languages (es, pt-BR, fr, de, ar) are not marketed until a native-speaker review is done.

## Day by day

**Day 0 — approval received**
- Release on iOS and Play (Play staged rollout if offered) — **needs founder approval**.
- Install from the public store on one iPhone and one Android; record → captions → export; Diagnostics → media self-test.
- Swap placeholder links in bios and the landing page; thank-you message to beta testers with the store links.
- Post: #1 (EN, gate G1), #26 (HE, G4/G2).

**Day 1**
- Read every review and support message; reply within 24 h. Triage with the beta-kit severity table.
- Post: #2 (G2). Launch post on X/Threads, EN + HE (texts in `docs/marketing/launch-kit.md` §3).

**Day 2**
- First community posts: one Hebrew creator group, one English creator forum — maker disclosure, no DMs.
- Post: #5, #28 (both gate "—").

**Day 3 — first decision point**
- Hotfix needed? Any S1 (lost take, prompter in video, crash on record/export, wrong charge) → pause
  promotion, fix, submit an update (and an expedited review request on iOS if needed) — **needs founder approval**.
- Post: #7.

**Day 4**
- Post: #10 (G3), #27 (HE, G4/G3).
- Ask beta testers once, without any incentive: "If the app helped you, an honest review helps us."

**Day 5**
- Analytics provider decision if not yet made (proposal: PostHog Cloud EU, `docs/business/analytics-providers-2026-12-08.md`);
  a new processor changes the privacy label and data-safety form — **needs founder approval**.
- Post: #16.

**Day 6**
- Post: #22 (G1). Reply to comments with short screen recordings rather than text where possible.

**Day 7 — week-1 review**
- Compare video themes (A–E) by views, saves, profile visits; keep the two best themes for week 2.
- Review store pages: which claim draws complaints? Adjust listing text only to make it more accurate.
- Post: #9 + a short "week one, what we fixed" note (only real fixes).

**Day 8**
- Product Hunt launch (tagline in `launch-kit.md` §3), founder answers comments all day — **needs founder approval**.
- Post: #6 (G2), #29 (HE).

**Day 9**
- Second round of community posts in places that allow it; answer questions, no repeat posting.
- Post: #17 (G7).

**Day 10 — paid acquisition decision**
- Recommendation: no paid ads until activation and ratings are stable and an analytics provider is live.
  Any ad test or boost — **needs founder approval** (spend).
- Post: #11 (G3), #30 (HE, G4).

**Day 11**
- Post: #18 (G1). Collect the top 5 feature requests from reviews and support.

**Day 12**
- Plan the first update (bug fixes + one small request); store submission — **needs founder approval**.
- Post: #13 (G5).

**Day 13**
- Post: #23 (G3). Draft the week-2 report.

**Day 14 — two-week review**
- Price test decision (see below). AI timing is not decided here.
- Post: #4, #20. Plan weeks 3–4 content from the best-performing themes.

Spares when a gate has not passed: #8, #12, #19, #24 (gate "—"), then #3, #14, #15, #21, #25 once their gates pass.

## Review prompt timing
- The app asks on its own after a video is saved to Photos (shares do not count): from the 3rd such save, at most 3 asks per user,
  at least 120 days apart (`expo-store-review`). The OS decides whether the dialog actually shows;
  the OS dialog was not tested on a device — **verify before use**.
- Do not add other in-app asks during these two weeks. Outside the app: one non-incentivized ask to
  beta testers (Day 4). Never offer rewards for reviews (store rules).
- If an S1 bug is live, pause promotion, not the prompt: it only fires after a successful export.

## Metrics to watch
**Analytics is opt-in** (Settings → "Share anonymous usage statistics", off by default) and **no
provider is enabled yet** (`src/services/analytics.ts`: release events go to a no-op sink). Until
the founder approves a provider, use store consoles (App Store Connect, Play Console + Android
vitals), the RevenueCat dashboard, store reviews, support messages and social stats.
Once a provider is live, opted-in users are a biased sample: read ratios and trends, not totals.

Events that exist (and only these):
| Question | Events |
|---|---|
| Do people get to a first video? | `app_open`, `onboarding_completed`, `first_run_step` (`script_created`, `take_recorded`, `exported`, `checklist_hidden`, tip dismissals) |
| Where do scripts come from? | `script_created.source` (blank / paste / file / template / sample; `ai` stays unused) |
| How do people record, and does it fail? | `recording_started.mode`, `recording_completed` (mode, durationSec), `recording_failed.code` |
| Is Voice Follow reliable? | `voice_follow_started`, `voice_follow_failed.code` |
| Captions | `captions_generated` (words, durationSec), `captions_failed.code` |
| Export | `export_completed` (captions, kind video / srt) |
| Monetization | `paywall_viewed.trigger`, `purchase_started`, `purchase_failed.reason`, `purchase_completed`, `purchase_restored.found`, `first_run_step` `upgrade_moment_shown/opened/dismissed` |
| Review prompt | `review_prompt_requested` (requested, not necessarily shown) |

`ai_request` and `ai_output_reported` stay silent while AI is off. Set alert levels after a Day 3
baseline; there is no real data yet, so no targets are written here.

## Decision points
| Day | Decision | Input | Approval |
|---|---|---|---|
| 0 | Release now or hold | store approval, preconditions | needs founder approval |
| 3 | Hotfix + pause promotion? | S1 reports, crash consoles | needs founder approval |
| 5 | Analytics provider | providers doc, privacy-label impact | needs founder approval |
| 7 | Which themes to keep | social stats | founder |
| 8 | Product Hunt launch | stable build, no S1 | needs founder approval |
| 10 | Paid ads test | activation, ratings, analytics live | needs founder approval (spend) |
| 12 | First update scope + submission | reviews, triage | needs founder approval |
| 14 | Price test via RevenueCat Offerings: two offerings (e.g. current set vs. one alternative from `price-scenarios-2026-12-08.md`), random assignment, judged by revenue per install, start only once install volume allows | RevenueCat data | needs founder approval |
| 14 | Free Voice Follow trial count (currently 3, provisional, in code) | paywall triggers, reviews | needs founder approval + app update |

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Prompter text or A/V drift seen in real videos | low if REC-02/03 passed | very high | beta gate; Day 0 self-check; pause promotion and hotfix |
| Voice Follow stalls on some phones / languages | medium | high (reviews) | claim "on supported phones"; Manual/Timed fallback in videos; track `voice_follow_failed` |
| Hebrew recognition weaker than English | medium | medium | HE videos with gate G4 only after device tests |
| Name confusion with existing "Promptly"-named apps | high if name unchanged | medium | final name before Day 0 (founder decision) |
| No analytics, so decisions are blind | high | medium | store consoles + RevenueCat; Day 5 provider decision |
| Awkward machine translations | medium | low–medium | no marketing in es/pt-BR/fr/de/ar until native review |
| Billing or trial complaints | low–medium | high (trust) | clear paywall text; fast replies; restore instructions in help |
| Community posts removed or seen as spam | medium | low | read each community's rules; one post per place; maker disclosure |
| Support volume to a personal inbox | medium | medium | support address decided 2026-12-13 (the founder's); reply templates in `support-replies.md`, FAQ on the EN and HE support pages |
| Free alternatives (CapCut, Instagram Edits) | high | medium | lead with Voice Follow, captions matched to the script, no account |
| Update rejected or slow review during a hotfix | low–medium | high | keep fixes small; submission needs founder approval |
