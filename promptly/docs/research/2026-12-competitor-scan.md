# Competitor scan: Promptly (December 2026)

Research date: **2026-12-05**. This scan adds to the earlier research (dated 2026-10-20) in this folder:
`competitor-matrix.md`, `user-pain-points.md`, `market-positioning.md`, `pricing-research.md`,
`product-opportunities.md` and `aso-keywords.md`. It does not repeat those files. Where an earlier
finding is still the best evidence, this file points to it.

## Method and limits (read first)

- **No page was loaded directly.** WebFetch failed with DNS errors (`ENOTFOUND`) for teleprompter.com,
  speakflow.com and bigvu.tv. The session's network blocks them. Search with `reddit.com` as the domain
  was refused ("domain not accessible to our user agent"). **No Reddit evidence is used.** The same was
  true in October.
- All evidence comes from **web search result text**: the search engine's indexed text and summaries of
  the cited pages. A quote can lag the live page or be cut short. Every claim below names the URL it
  came from.
- **Source types:**
  - store listing (App Store / Play, as indexed);
  - vendor (the company's own site or help pages);
  - review site (Capterra, G2, GetApp, Trustpilot, AppSumo, justuseapp);
  - **competitor-authored**: one vendor writing about another. Teleprompter.com publishes most of the
    comparison and "review statistics" content in this category. Its numbers are biased and not
    internally consistent (see §1.4).
- No download, revenue or market-share numbers are claimed. Percentages appear only when a named source
  published them, and the source is labelled.
- "Could not verify" means the search found no source either way.

## What changed since the October research

| Finding | Source | Why it matters for Promptly |
|---|---|---|
| Teleprompter.com says voice scrolling (VoiceGlide) is on its **free** plan. Free exports carry a **watermark**. | Vendor: https://www.teleprompter.com/pricing · https://www.teleprompter.com/compare/teleprompter-vs-teleprompter-for-video | Promptly's free tier is the reverse: no watermark, and 10 free Voice Follow takes (3 until the founder decision of 2026-12-13) (`docs/business/pricing-model.md`). See §(c) and improvement 5. |
| Teleprompter.com lists right-to-left language support. Hebrew is **not named** in the results found. | Vendor: https://www.teleprompter.com/ | Hebrew RTL is no longer something only Promptly offers. Could not verify whether its voice scrolling works in Hebrew. |
| Teleprompter.com tiers: Pro $19.99/mo or $7.50/mo billed yearly; Max $49.99/mo or $24.99/mo billed yearly. The Team price differs between two of its own pages. | Vendor: https://www.teleprompter.com/pricing · https://www.teleprompter.com/about-us | The annual anchor ($89.99/yr) is unchanged from October. |
| BIGVU: only **subscribers** can upload a take to the cloud for captions, green screen or styling. Upload "takes a few minutes", on Wi-Fi. | Vendor FAQ, via search: https://faq.bigvu.tv/en/article/1c1zkbh/ | Promptly's on-device captions skip both the upload and the paywall. |
| Speakflow: free accounts get **10 minutes of Flow per month**, according to its own pages. An older post says unlimited. Speakflow also sells one-time passes: $12 for 7 days, $24 for 30 days, $59 for 90 days. | Vendor: https://www.speakflow.com/voice-activated-teleprompter · https://www.speakflow.com/pricing/plus-pass | A time-boxed pass is another way to sell without a subscription. Noted only; no recommendation. |
| Norton Five's US listing shows **Premium Annual $29.99**; October's figure was $34.99. Prices vary by region. | Store listing, via search: https://apps.apple.com/us/app/id1139307843 | Promptly's proposed $34.99/yr is now at or above the closest competitor's US price. The founder's pricing decision should re-check this. |
| Instagram's teleprompter is in the main Reels camera, rolled out gradually since about late May 2026. Its speed is set manually. No voice-following was found. | Press: https://www.socialmediatoday.com/news/instagram-introduces-teleprompter-tool/821564/ · https://www.indiatvnews.com/technology/news/instagram-brings-teleprompter-for-reels-creators-heres-how-it-works-2026-05-27-1042612 | Same as October: the free built-in tools still do not follow your voice. |
| No 2026 CapCut update adding voice scrolling was found. | CapCut, via search: https://www.capcut.com/resource/best-teleprompter-app · competitor-authored: https://www.teleprompter.com/blog/teleprompter-com-vs-capcut-teleprompter | Unchanged. |

---

## 1. Competitor profiles

Six apps are profiled: the five named in the brief that had usable evidence, plus Teleprompter.com.
Teleprompter.com is the largest dedicated cross-platform prompter, and most of the category's
comparison content comes from it.

### 1.1 Teleprompter for Video (Norton Five): closest direct competitor

- **Core flow:**
  1. Write or paste a script.
  2. Record with the front camera, the script near the lens, scrolling by speed or by voice ("voice-assisted scrolling").
  3. Post-edit: subtitles, logo, music.
  4. Save or share.

  A 3×3 positioning grid and remote control of scrolling and recording are listed.
  Store listing, via search: https://apps.apple.com/us/app/id1139307843
- **Praised:**
  - It saves time recording video content (review summary: https://justuseapp.com/en/app/1139307843/teleprompter-for-video/reviews).
  - It has the highest rating among the big apps: 4.87 in one roundup. The roundup is published by BIGVU, a competitor: https://bigvu.tv/blog/de/die-besten-teleprompter-apps-im-jahr-456/
  - The 2026 listing promotes a "big upgrade" to AI Eye Contact Enhancement: https://apps.apple.com/us/app/id1139307843
- **Recurring complaints:**
  - **Audio and mic:**
    - After an update, AirPods Pro were no longer recognised as a mic: "no sound comes through with my video" (https://justuseapp.com/en/app/1139307843/teleprompter-for-video/reviews).
    - Teleprompter.com's analysis says 17% of this app's 1–2★ reviews mention mic or sound problems, the highest in its sample. It lists "voice recognition failing with an external DJI microphone" among them. Competitor-authored: https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews
    - October already had more examples (external mic broke after an update): `user-pain-points.md` §6.
  - **Subtitle styling:** one user has to finish subtitle colours on a computer to match their colour scheme. Store listing review, via search: https://apps.apple.com/us/app/id1139307843
  - Voice scroll stalls, trial charges, the 750-character paywall: see `user-pain-points.md` §1, §7, §8.
- **Pricing:**
  - Free for scripts up to 750 characters ("around 1 minute of video with no watermarks").
  - Premium Annual $29.99 and Premium Monthly about $8.99–$9.99 on the US listing; several entries are shown, and prices vary by region.
  - The sister app "Teleprompter for Business" is $49.99 one-time.

  Source: https://apps.apple.com/us/app/id1139307843 · https://apps.apple.com/us/app/id1514769922
- **Could not verify:** SRT export in the current listing. October's research cited it; no result in this scan mentions it.

### 1.2 BIGVU: teleprompter + captions + AI suite

- **Core flow:**
  1. Write a script on the web or in the app (AI scripts available).
  2. Record with the teleprompter.
  3. Upload the take to the cloud (subscribers only) for captions, green screen and styling.
  4. Render and publish.

  Vendor FAQ, via search: https://faq.bigvu.tv/en/article/1c1zkbh/ · Capterra: https://www.capterra.com/p/158095/BIGVU/reviews/
- **Praised:**
  - The teleprompter is easy to use and a main reason people buy.
  - "Very simple and minimal; but yet intuitive."
  - Support and tutorials get good marks.

  Sources: https://www.capterra.com/p/158095/BIGVU/reviews/ · https://www.g2.com/products/bigvu/reviews
- **Recurring complaints:**
  - **Billing and cancellation:**
    - No cancel button before the trial ended; charged the same day (Trustpilot: https://nl.trustpilot.com/review/bigvu.tv).
    - "Charged $89.99 for a year" after clicking through the cancel prompts (Play review, via search: https://play.google.com/store/apps/details?id=bigvu.com.reporter&hl=en_IN).
    - Plans called "unbelievably expensive" (App Store review, via search: https://apps.apple.com/us/app/bigvu-teleprompter-captions-ai/id1124958568).
  - **A/V sync and audio:**
    - Sound lags the video; the final video was not synced (https://nl.trustpilot.com/review/bigvu.tv · https://appsumo.com/products/bigvu/reviews/?page=4).
    - Audio "will randomly cut off halfway through filming" (App Store, via search: https://apps.apple.com/us/app/bigvu-teleprompter-captions-ai/id1124958568).
  - **Captions:**
    - They can only sit in the bottom half of the frame (https://www.capterra.co.uk/software/158095/bigvu).
    - They are hard to add and edit (https://www.capterra.com/p/158095/BIGVU/reviews/?page=2).
    - They sometimes appear at the wrong moment (https://www.g2.com/products/bigvu/reviews).
  - **Rendering is slow**, especially for longer videos (https://www.capterra.com/p/158095/BIGVU/reviews/ · https://www.g2.com/products/bigvu/reviews).
  - **Eye-contact fix** "looks unnatural" (https://www.capterra.ca/reviews/158095/bigvu).
  - **Sync:** a script made on a PC never appeared in the app (https://appsumo.com/products/bigvu/reviews/?page=4). Saved phone videos don't always reach the desktop app (https://www.g2.com/products/bigvu/reviews).
  - One reviewer wants the **script to advance automatically** (https://www.capterra.com/p/158095/BIGVU/reviews/?page=2).
- **Pricing:**
  - Web, as of October: free plan with watermark at 720p; Starter $12/mo; AI Pro $19/mo; Max $49/mo (`pricing-research.md`).
  - iOS IAPs, per a third party: $24.99/mo, $99.99 for 6 months, $139.99/yr (https://teleprompter.works/blog/bigvu-review-and-pricing/).
  - **Could not verify** the live 2026 pricing page; bigvu.tv was unreachable.
- **Ratings:** App Store 4.7 (about 35K ratings) and Google Play 4.5 (about 68.9K), via search (https://apps.apple.com/us/app/bigvu-teleprompter-captions-ai/id1124958568 · https://play.google.com/store/apps/details?id=bigvu.com.reporter&hl=en_IN). The competitor-authored analysis says 49% of the BIGVU reviews it sampled are 1★ (https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews). The two pictures differ a lot. The store average is the more reliable one.

### 1.3 PromptSmart Pro (VoiceTrack)

- **Core flow:**
  1. Import or write a script.
  2. Start the prompter; VoiceTrack follows your speech and holds its place while you go off-script.
  3. Optionally record.

  Store listing: https://apps.apple.com/app/id894811756
- **Praised:**
  - Voice tracking: "When it works, it's the best!"
  - Script import is easy.

  G2: https://www.g2.com/products/promptsmart/reviews
- **Recurring complaints:**
  - **Voice tracking:**
    - "Works smoothly halfway through a take and then skips ahead randomly" (G2: https://www.g2.com/products/promptsmart/reviews).
    - Most reviews cite inconsistent tracking and instability, per an aggregator summary (https://chrome-stats.com/d/id894811756).
  - **Purchases and accounts:**
    - An update made a user "lose your subscription and have to pay again" (AppFollow: https://apps.appfollow.io/ios/promptsmart-pro-teleprompter/894811756?country=us).
    - A mid-2026 reviewer could not sign back in, found no support contact, and asked for a refund. Via search summary of the store listing: https://apps.apple.com/app/id894811756
  - **Language and mic limits (listing):**
    - VoiceTrack is English only.
    - An "external wired microphone recommended".
    - About 30 minutes of continuous VoiceTrack is a guideline.

    https://apps.apple.com/app/id894811756
- **Pricing:**
  - $29.99 upfront.
  - Optional "Extended" subscription (remote control, file sync, Scroll Assist) with a one-month intro trial. The listing shows IAPs of $3.99 and $34.99. https://apps.apple.com/app/id894811756
  - Trial length differs between sources (could not verify).

### 1.4 Teleprompter.com (VoiceGlide)

- **Core flow:**
  1. Write a script on web, phone or Mac; it syncs through the cloud.
  2. Pick one of four scroll modes (VoiceGlide voice scroll, fixed speed, fixed time, WPM).
  3. Record.
  4. Export. Free exports are watermarked.

  Vendor: https://www.teleprompter.com/ · https://www.teleprompter.com/pricing
- **Praised:**
  - The vendor says VoiceGlide appears in 11% of reviews in its sample and 91% of those mentions are positive. Self-reported: https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews
  - Called the most well-rounded Android option; source is vendor-adjacent: https://www.teleprompter.com/blog/best-teleprompter-apps-for-android
- **Recurring complaints:**
  - Voice follow works on one iPad and not another, so the user reinstalls repeatedly (store review, via search: https://apps.apple.com/app/id1420515755).
  - "Intrusive UI and pop-ups" (same page).
  - Trial billing: October found an FAQ titled "I got charged immediately instead of 7 days free trial" (`user-pain-points.md` §8).
  - A third-party aggregator rates sentiment 58.9% negative; its method is not published (https://justuseapp.com/en/app/1420515755/teleprompter/reviews).
- **Pricing:**
  - Starter is free, with a watermark.
  - Pro: $19.99/mo, or $7.50/mo billed yearly ($89.99/yr on the App Store).
  - Max: $49.99/mo, or $24.99/mo billed yearly.
  - 7-day trial on annual; 30-day money-back.

  https://www.teleprompter.com/pricing · https://apps.apple.com/app/id1420515755
- **On its "review statistics" post:**
  - Its headline claim is that subscription and pricing complaints are the biggest driver of negative reviews across all apps.
  - The sample size is given as 5,356 in one place and 5,598 in another.
  - BIGVU's crash share appears as 27% in one section and 20.1% in the table.

  Use it for themes, not numbers: https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews

### 1.5 Speakflow (web-first, teams)

- **Core flow:**
  1. Write a script in the browser.
  2. Start Flow (voice scroll).
  3. Use it as an overlay for Zoom, Meet or Teams, or record in the browser or app.
  4. Download the take.

  Flow stops listening after about 30 s of silence and resumes when you speak. "Remote" lets one device control another. Vendor: https://www.speakflow.com/voice-activated-teleprompter · https://www.speakflow.com/guide
- **Praised:** the concept and features, including from a reviewer who rated it low (https://www.getapp.co.uk/software/2155014/speakflow). Independent coverage is thin; SourceForge has no reviews (https://sourceforge.net/software/product/Speakflow).
- **Recurring complaints:** Flow mode "continually glitches". During recording with a third-party video app and the overlay on, it "will randomly skip multiple lines" (https://www.getapp.co.uk/software/2155014/speakflow). These are single-user reports; **no recurrence could be verified.**
- **Pricing:**
  - Free (10 min Flow/month per its own pages).
  - Plus $15/mo yearly or $19 monthly; Premium $35/mo yearly; Studio $89/mo yearly or $129 monthly.
  - Passes: $12 for 7 days, $24 for 30 days, $59 for 90 days.

  https://www.speakflow.com/pricing · https://www.speakflow.com/pricing/monthly · https://www.speakflow.com/pricing/plus-pass
- **Relevance:** low for short-form phone creators. Its value is in teams, desktop and video calls.

### 1.6 Elegant Teleprompter (Android utility)

- **Core flow:**
  1. Paste text or open a .txt file.
  2. Run the prompter in a **floating window** over another app (for example, the system camera).
  3. Record in that other app.

  Listing mirror: https://cafebazaar.ir/app/com.ayman.elegantteleprompter?l=en
- **Praised:** the floating mode, called "super useful" (https://grand-screen.com/apps/elegant-teleprompter-pro/). Rated 4.7 from about 1.4K reviews on Play for the Pro app, per a third party (https://apppricinglab.com/app/google_play/com.ayman.elegantteleprompter.paid).
- **Complaints:** **none could be found** in indexed sources. Teleprompter.com's page calls it limited in scope, but that page is competitor-authored (https://www.teleprompter.com/compare/teleprompter-vs-elegant-teleprompter).
- **Pricing:** free with ads; Pro is a separate paid app at $3.99 (https://apppricinglab.com/app/google_play/com.ayman.elegantteleprompter.paid · https://cafebazaar.ir/app/com.ayman.elegantteleprompter?l=en).

### 1.7 Free built-ins (context, not profiled in full)

- **Instagram Reels camera:** paste or write a script. It scrolls near the front camera, with speed and size sliders. Rolled out gradually. Voice-following was not found. https://www.socialmediatoday.com/news/instagram-introduces-teleprompter-tool/821564/ · https://www.igeeksblog.com/instagram-built-in-teleprompter-feature/
- **CapCut:** manual speed only, according to CapCut's own resource pages and a competitor's comparison. https://www.capcut.com/resource/best-teleprompter-app · https://www.teleprompter.com/blog/teleprompter-com-vs-capcut-teleprompter

---

## 2. Answers for Promptly

Status of Promptly features is taken from `docs/PROJECT_SUMMARY.md`, `docs/product/prd.md` and
`docs/business/pricing-model.md`. **Nothing in Promptly has been verified on a real phone.**

### (a) Baseline expectations a v1 must meet

These are table stakes: every profiled paid competitor offers them, or their absence draws complaints.

1. **Text near the lens, with adjustable speed and size.** Even the free Instagram and CapCut tools offer this (§1.7). Promptly: built (TP-1/TP-2).
2. **Voice scrolling that does not skip ahead.** Skipping ahead is the most repeated failure:
   - PromptSmart "skips ahead randomly" (§1.3);
   - Speakflow "skip[s] multiple lines" (§1.5);
   - Teleprompter.com works on one device and not another (§1.4).

   Competitors that offer it are expected to handle pauses. Speakflow's Flow resumes after silence (§1.5). Promptly: built (VF-1 holds on silence, no backward jumps), device-unverified.
3. **Recording with reliable audio, including external mics.** Audio and mic problems are the top 1–2★ theme for the closest competitor (§1.1) and a recurring BIGVU complaint (§1.2). Promptly: mic check built, with input-type detection (`src/features/recording/micCheck.ts`); thresholds not calibrated on devices.
4. **Billing you can understand and cancel.** Trial charges and cancel friction appear at BIGVU (§1.2), Teleprompter.com (§1.4) and Norton Five (`user-pain-points.md` §8). A purchase must survive updates; PromptSmart is the counter-example (§1.3). Promptly: restore and manage screens built; RevenueCat not configured yet.
5. **Captions that are on time and editable on the phone.** BIGVU reviewers complain about mistimed captions, fixed placement and hard editing (§1.2). A Norton Five user finishes subtitle colours on a computer (§1.1). Promptly: editor with retime and styles built (CAP-1).
6. **Scripts that do not get lost.** A BIGVU script made on PC never appeared in the app (§1.2). Promptly has no sync (a deliberate non-goal), so the local library and backup must be solid. Backup import now has a UI (Settings › Privacy › Import, `src/services/backupImport.ts`; update 2026-12-13).
7. **Remote control.** Offered by Norton Five, PromptSmart (paid Extended), Teleprompter.com and Speakflow (§1.1, §1.3–1.5). Promptly: Bluetooth/keyboard remote built.

### (b) Where steps or effort can be cut

| Competitor step | Who | Promptly today | Cut |
|---|---|---|---|
| Upload the take to the cloud, subscribers only, a few minutes on Wi-Fi, before captions | BIGVU (https://faq.bigvu.tv/en/article/1c1zkbh/) | On-device captions, free tier included | Already cut. Say "captions stay on your phone, no upload" in the listing **only after** device tests pass. |
| Slow render before you can post | BIGVU (https://www.capterra.com/p/158095/BIGVU/reviews/) | Burn-in on device; speed unknown | Start caption transcription as soon as recording stops, so captions are ready when the preview opens (improvement 3). |
| Finish subtitle styling on a computer | Norton Five (§1.1) | 5 styles + editor in the app | Already cut. Keep "edit a word" to ≤ 2 taps (REQ-CAP-3 in `product-opportunities.md`). |
| Re-record the whole script after a slip late in the take | Implied by all single-take apps; BIGVU user wants auto-advance (https://www.capterra.com/p/158095/BIGVU/reviews/?page=2) | Tap-to-jump exists during a take (`src/app/record/[id].tsx`, `onTapChar`) | Let the creator start a new take from any line (improvement 2). |
| Create an account before the first recording | Teleprompter Apps' app could not get past account creation in one test (BIGVU-authored: https://bigvu.tv/blog/de/die-besten-teleprompter-apps-im-jahr-456/) | No account (PRD non-goal) | Already cut. Keep it out of v1. |
| Type the script again, or paste one chunk at a time | BIGVU PC→app sync failure (§1.2) | Paste-append in the editor; .txt / .md import through the system file picker (shipped, `src/services/scriptFileImport.ts`; update 2026-12-13) | .docx / .pdf import later. |
| A mic check on every take | n/a | Mic check before recording | **Recommendation (not verified in code):** keep it one tap and skippable, and remember the last good result per input. |

### (c) Recurring competitor problems Promptly can avoid

1. **Paying to remove your own watermark.** Teleprompter.com's free exports are watermarked (§1.4); so are BIGVU's free exports, as of October. Promptly's free tier has no watermark (`pricing-model.md`). **Keep that.**
2. **Paying to get captions processed.** BIGVU limits cloud captions to subscribers (§1.2). Promptly includes on-device captions, every caption style and SRT export for free (burn-in too in builds that turn it on; it is off in the 1.0 store build). **Keep that.**
3. **Voice follow that is quietly worse on Bluetooth and external mics.** PromptSmart recommends a wired mic (§1.3). There are AirPods and DJI failures (§1.1). Promptly already warns that Bluetooth sound quality is worse (`src/localization/en.ts`, `mic.bluetoothNote`). It does not yet tie that warning to **Voice Follow** accuracy (improvement 1).
4. **Purchases lost after an update, and dead-end support.** Both are reported at PromptSmart (§1.3). Ways to avoid them:
   - one RevenueCat entitlement with Restore (already designed);
   - a visible support email, still a founder decision (`PROJECT_SUMMARY.md` §7);
   - a test that upgrades the app over an existing purchase, in the TestFlight checklist.
5. **Trial confusion and cancel friction** (§1.2, §1.4). Ways to avoid them:
   - show the charge date on the paywall (already a rule in `pricing-model.md`);
   - Manage/cancel ≤ 2 taps from Settings;
   - no weekly plan.
6. **Captions fixed to one area of the frame** (BIGVU, §1.2). Promptly lets you choose one of three caption positions, upper, middle or lower, all clear of the platforms' bottom UI (checked in code on 2026-12-06: `src/features/captions/captionStyles.ts`, the `Position` control in the captions editor). How it looks in the exported video still needs a device check.
7. **Gaze "fixes" that look fake.** BIGVU's eye fix "looks unnatural" (§1.2). Promptly's answer is layout (text close to the lens), not AI correction. Keep correction out of v1 (see (e)).

### (d) Focused improvements, ranked by value/effort (max 5)

Value is judged from how often the problem appears in §1. Effort is a rough estimate from the existing
code. Both are judgments, not measurements.

| # | Improvement | Evidence | Effort | Fits v1 without AI and without new paid services? |
|---|---|---|---|---|
| 1 | **Voice Follow + mic route warning.** When Voice Follow is on and the active input is Bluetooth (already detected by `micCheck.ts`), show a short note before the take: following may lag; the phone mic or a wired/USB mic works best; Timed mode is an option. A string and a condition on existing data. | PromptSmart recommends a wired mic (https://apps.apple.com/app/id894811756); AirPods/DJI failures (https://justuseapp.com/en/app/1139307843/teleprompter-for-video/reviews · https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews) | S | **Yes.** Base the wording on what the device test shows; do not claim accuracy numbers. |
| 2 | **Start a take from any line.** Before recording, tap a line → the take starts there (reuses `jumpToChar`). No stitching in v1. A slip near the end then costs one retake from that line, not the whole script. | Single-take re-records are implied across the category; a user asks for auto-advance (https://www.capterra.com/p/158095/BIGVU/reviews/?page=2); Cue sells section merging (`competitor-matrix.md` §12–13) | S–M | **Yes.** |
| 3 | **Captions start on stop.** Begin on-device transcription right after the take ends, so captions are usually ready when the creator opens the preview. Keep a visible "Generating captions…" state and allow cancel. | Slow render/processing complaints (https://www.capterra.com/p/158095/BIGVU/reviews/ · https://www.g2.com/products/bigvu/reviews); BIGVU needs a cloud upload first (https://faq.bigvu.tv/en/article/1c1zkbh/) | M | **Yes**, but it depends on device behaviour: the recognizer may still be holding the mic/audio session after Voice Follow (`PROJECT_SUMMARY.md` §8). Only after the device test pass. |
| 4 | **Import a script from a text file** (.txt; .docx/.pdf later). Teleprompter Apps' free tier imports Word/PDF/txt (`competitor-matrix.md` §2), and Elegant opens .txt files (https://cafebazaar.ir/app/com.ayman.elegantteleprompter?l=en). The same picker also unblocks the backup-import UI. | BIGVU PC→app script loss (https://appsumo.com/products/bigvu/reviews/?page=4) | S–M | **Yes**: no AI, no paid service. It **needs approval for a new dependency** (expo-document-picker, already flagged in `PROJECT_SUMMARY.md` §8). |
| 5 | **Free-tier clarity for Voice Follow.** Show "9 of 10 free Voice Follow takes left" *before* a take starts, never as a paywall mid-take. Separately, the founder may want to re-weigh the 3-take limit: Teleprompter.com puts voice scrolling on its free plan (https://www.teleprompter.com/pricing). | Pricing/subscription is the top negative-review theme (competitor-authored: https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews); the free-plan contrast above | S (counter) | **Yes** for the counter. Changing the limit is a **pricing decision that needs founder approval.** |

All five are offline and on-device. None needs the AI proxy or a new vendor.

### (e) Additions that would only add load (leave out of v1)

| Addition | Who has it | Why it adds load for Promptly |
|---|---|---|
| AI eye-contact correction | BIGVU AI Pro; Norton Five Premium (§1.1, §1.2) | Paid ML or a cloud service. Reviewers call the result unnatural (https://www.capterra.ca/reviews/158095/bigvu). Already P2 in the PRD. |
| Cloud script sync, accounts, web/desktop apps | Teleprompter.com, Speakflow, BIGVU | Sync failures are a complaint in themselves (§1.2). Adds a backend, auth and privacy forms. PRD non-goal. |
| Team workspaces, collaboration, comments | Speakflow Premium/Studio (https://www.speakflow.com/pricing) | Not the audience (solo phone creators). |
| Floating prompter over other camera apps | Elegant, Norton Five Premium | Android overlay permission plus iOS limits. It works against Promptly's own camera and caption flow. Post-v1 at most (`product-opportunities.md` O11). |
| Music library, logo, green screen, B-roll, dubbing, avatars | Norton Five, BIGVU | Licensing and paid services. It turns the app into the video editor the founder ruled out (`PROJECT_SUMMARY.md` §1, decision 5). |
| Social posting or social-media audit | BIGVU (`competitor-matrix.md` §3) | Platform APIs, review risk, upkeep. PRD: share sheet only. |
| Multi-device remote (phone controls tablet) | Speakflow, Teleprompter.com (https://www.speakflow.com/guide) | Networking and pairing for a rare short-form use case. The Bluetooth remote covers hands-free use. |
| Weekly plans and day passes | Teleprompter for Reels (weekly); Speakflow (passes) | More products and review surface. The weekly plan is already ruled out in `pricing-model.md`. |
| More caption styles beyond the current five, and 4K as a default | Many | Testing load across devices before the basics are verified on a phone. |

---

## Sources (all accessed via web search on 2026-12-05; none loaded directly)

**Teleprompter for Video (Norton Five)**
- https://apps.apple.com/us/app/id1139307843
- https://apps.apple.com/us/app/id1514769922
- https://justuseapp.com/en/app/1139307843/teleprompter-for-video/reviews

**BIGVU**
- https://faq.bigvu.tv/en/article/1c1zkbh/
- https://www.capterra.com/p/158095/BIGVU/reviews/
- https://www.capterra.com/p/158095/BIGVU/reviews/?page=2
- https://www.capterra.ca/reviews/158095/bigvu
- https://www.capterra.co.uk/software/158095/bigvu
- https://www.g2.com/products/bigvu/reviews
- https://nl.trustpilot.com/review/bigvu.tv
- https://appsumo.com/products/bigvu/reviews/?page=4
- https://apps.apple.com/us/app/bigvu-teleprompter-captions-ai/id1124958568
- https://play.google.com/store/apps/details?id=bigvu.com.reporter&hl=en_IN
- https://teleprompter.works/blog/bigvu-review-and-pricing/
- https://bigvu.tv/blog/de/die-besten-teleprompter-apps-im-jahr-456/

**PromptSmart**
- https://apps.apple.com/app/id894811756
- https://www.g2.com/products/promptsmart/reviews
- https://chrome-stats.com/d/id894811756
- https://apps.appfollow.io/ios/promptsmart-pro-teleprompter/894811756?country=us

**Teleprompter.com**
- https://www.teleprompter.com/
- https://www.teleprompter.com/pricing
- https://www.teleprompter.com/about-us
- https://www.teleprompter.com/compare/teleprompter-vs-teleprompter-for-video
- https://www.teleprompter.com/blog/stats-teleprompter-app-store-reviews
- https://www.teleprompter.com/blog/best-teleprompter-apps-for-android
- https://apps.apple.com/app/id1420515755
- https://justuseapp.com/en/app/1420515755/teleprompter/reviews

**Speakflow**
- https://www.speakflow.com/pricing
- https://www.speakflow.com/pricing/monthly
- https://www.speakflow.com/pricing/plus-pass
- https://www.speakflow.com/voice-activated-teleprompter
- https://www.speakflow.com/guide
- https://www.getapp.co.uk/software/2155014/speakflow
- https://sourceforge.net/software/product/Speakflow

**Elegant Teleprompter**
- https://cafebazaar.ir/app/com.ayman.elegantteleprompter?l=en
- https://apppricinglab.com/app/google_play/com.ayman.elegantteleprompter.paid
- https://grand-screen.com/apps/elegant-teleprompter-pro/
- https://www.teleprompter.com/compare/teleprompter-vs-elegant-teleprompter

**Built-in teleprompters (Instagram, CapCut)**
- https://www.socialmediatoday.com/news/instagram-introduces-teleprompter-tool/821564/
- https://www.indiatvnews.com/technology/news/instagram-brings-teleprompter-for-reels-creators-heres-how-it-works-2026-05-27-1042612
- https://www.igeeksblog.com/instagram-built-in-teleprompter-feature/
- https://www.capcut.com/resource/best-teleprompter-app
- https://www.teleprompter.com/blog/teleprompter-com-vs-capcut-teleprompter

## What was done with this (2026-12-05)
- **d5, free Voice Follow takes left:** already shown on the setup screen before a take
  (`prepare.voiceTrial`). Nothing to add.
- **d2, start from a tapped line:** tapping the script already jumps there during a take.
  Starting a new take from a chosen line would be a feature; deferred.
- **d1, Bluetooth warning before Voice Follow:** the mic check already detects Bluetooth and warns.
  A warning without a mic check would need the audio route before recording. Deferred until device
  tests show whether Bluetooth actually hurts Voice Follow.
- **d3, start captions automatically:** deferred until device tests show the mic is free in time.
- **d4, import a .txt script:** ~~needs a new dependency (document picker), which needs approval.~~ Shipped since (expo-document-picker approved; .txt and .md, `src/services/scriptFileImport.ts`; update 2026-12-13).
- **Pricing:** the points above went into `docs/launch/decisions-2026-12-06.md` §6.
