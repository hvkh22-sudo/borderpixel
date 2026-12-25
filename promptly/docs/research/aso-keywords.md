# ASO Keyword Observations

Research date: 2026-10-20.

## Method and strict limitations
- The App Store and Google Play **in-store search could not be accessed**: fetches to apps.apple.com and play.google.com were blocked or failed DNS.
- The observations below come from **web search results restricted to apps.apple.com / play.google.com** for each phrase. That is a proxy for title/subtitle keyword relevance. It is **not** in-store rank.
- **No search volumes, difficulty scores or install estimates are given. None were observed.**
- The order below is the order the web search returned. It shows which listings are indexed for the phrase, not App Store ranking.
- Next step (manual): check real in-store ranks on a US device or with an ASO tool (AppTweak, Sensor Tower, AppFigures) before finalizing metadata.

## Per keyword

### "AI Teleprompter" (apps.apple.com)
Results: Ai Teleprompter App (id6759321935) · GlideGear: AI Teleprompter Pro · VoicePrompter AI Teleprompter · FlowPrompter – AI Teleprompter · AI Teleprompter (id6756862906) · AI teleprompter app for video · **Prompty: AI Video Teleprompter** · ScrollVox – AI Teleprompter · AI Teleprompter for Video · Teleprompter TikCue.
- **Observation:** The phrase is saturated by many small apps that put "AI Teleprompter" in the title. None of the big incumbents (Norton Five, Teleprompter.com, PromptSmart) appeared. Exact-match titles dominate.

### "Teleprompter for Video" (App Store + Play)
Results: **Teleprompter for Video (Norton Five)**, iOS and Play, top · Teleprompter – Video Scripts (Play) · **Teleprompter.com (Play)** · Teleprompter For Video – FoxCue · Teleprompter For Video & Audio (Play) · Teleprompter For Video – Pro (Play) · Teleprompter for Video Scripts (Play) · Teleprompter For Video App Pro (iOS).
- **Observation:** Norton Five owns the exact phrase (it is their brand name) on both stores. Many copycat titles exist. Hard to win head-on.

### "Teleprompter for TikTok" (App Store + Play)
Results: Teleprompter For Video – Pro (Play) · **VoicePrompter** (Play and iOS) · Teleprompter™ (iOS) · Teleprompter Video – TrendTalk (Play) · Teleprompter-Scrolling Scripts (iOS) · Teleprompter for Video & Reels (Play) · Cue: Teleprompter (iOS) · Pocket Teleprompter (Play) · Teleprompter: AI Notes Voice (iOS).
- **Observation:** No app was seen with "TikTok" in its title (likely trademark-avoidance). Relevance comes from descriptions. This is a fragmented, low-incumbent space and a potential opening via the description and subtitle. Avoid "TikTok" in the title or subtitle; check Apple guideline 2.3.7 / trademark rules.

### "Reels Teleprompter" (App Store + Play)
Results: Teleprompter for Video & Reels (Play) · Teleprompter for Reels (iOS, id6794462208) · ReelPrompt (Play) · SPEAK flow (Play) · Teleprompter: Captions & Video (iOS) · Reelvana: Teleprompter Reels (Play) · Creator Cam: Teleprompter (iOS) · Teleprompter | Voice Track (iOS) · Teleprompter For Video – Pro (Play) · Teleprompter & Video Prompter (Play).
- **Observation:** "Reels" is used in titles by small apps. No incumbent was seen. Fragmented.

### "Voice Tracking Teleprompter" (App Store + Play)
Results: Teleprompter | Voice Track (iOS, id6759484297) · **PromptSmart Pro** · PromptSmart Lite · VoicePrompter (Play) · PromptSmart+ · Voice Teleprompter – Scripttie · Teleprompter: OtterScroll (Play + iOS) · Smart Prompter (Play).
- **Observation:** PromptSmart (3 listings) owns the concept, with VoicePrompter and OtterScroll as challengers. Norton Five and Teleprompter.com did not appear for this phrasing, even though both offer voice scroll. Adjacent phrasings seen in titles: "Voice Scroll" (Teleprompter: AI Voice Scroll, AI Teleprompter: Voice Scroll), "Voice Teleprompter".

### "Teleprompter with Captions" (App Store + Play)
Results: Teleprompter – AI Captions App (iOS, 4.9★ / 475 ratings) · Teleprompter Video & Captions · Teleprompter & Captions AI · **BIGVU Teleprompter & Captions** (Play) · Captions & Teleprompter AI · Teleprompter (Teleprompter Apps Ltd) · **Teleprompter for Video (Norton Five)** · Teleprompter for Video (Play, com.teleprompter.video.captions) · AutoCap: Captions & Teleprompter (Play) · Teleprompter for Video Pro (Subtitles).
- **Observation:** BIGVU uses "Teleprompter & Captions" as its Play title. Many small apps use the "Teleprompter + Captions" title pattern. Incumbents are present.

## Cross-cutting observations
1. **Generic-name saturation.** Dozens of listings are titled "Teleprompter …". Exact-match titles look like the dominant ASO tactic (inference from titles seen).
2. **Name conflict.** "Promptly Pro Teleprompter" (id6757360688) and "Prompty: AI Video Teleprompter" (id6767272173) exist, and a non-teleprompter "Promptly" (id6797143717) is also listed. A "Promptly" brand would compete for its own name. **Recommend a naming and trademark review (founder decision).**
3. **Uncontested-looking modifiers.** No incumbent was seen for combinations like "voice follow", "hook", "script to captions", or "Shorts teleprompter". These are candidates for subtitle and keyword-field testing (UNVERIFIED for volume).
4. **Platform trademarks.** Competitors avoid "TikTok"/"Instagram" in titles and use "Reels" and "Shorts" (generic words) instead.

## Candidate metadata to test (hypotheses, not recommendations of volume)
**Updated 2026-12-13 (B29):** the launch build ships with the AI service off, so no "AI" in the title,
subtitle or keyword field (the earlier "[Brand]: AI Teleprompter" title and the `ai,writer` keywords are
withdrawn until a build turns AI on). Third-party trademarks such as TikTok, Instagram and YouTube stay
out of the name, subtitle and keywords. Apple's App Review Guideline 2.3.7 (read 2026-12-13 on
developer.apple.com/app-store/review/guidelines): *"Choose a unique app name, assign keywords that
accurately describe your app, and don't try to pack any of your metadata with trademarked terms,
popular app names, pricing information, or other irrelevant phrases just to game the system."*
"Reels" and "Shorts" are ordinary words and stay allowed. Words already in the name or subtitle are
indexed by Apple, so repeating them in the keyword field wastes characters.

- Title (30 chars): "[Brand] Teleprompter" (current draft) or "[Brand] Teleprompter & Captions".
- Subtitle (30 chars): "Follows your voice + captions" (current, 2026-12-25). The earlier "Teleprompter that follows you"
  repeated a word of the name, which Apple indexes once; the other six languages changed the same way.
  "voice" and "captions" therefore left the keyword fields.
- iOS keyword field ideas: tracking,scroll,subtitles,srt,script,hook,reels,shorts,creator,autocue,prompter,speech,vlog.
  The current fields are in `store/metadata/<locale>/keywords.txt`; `scripts/__tests__/storeMetadata.test.js` checks
  the 100-character limit, no repeat of a name or subtitle word, no trademark and no "AI", and
  `node scripts/storeClaims.js` applies the trademark and "AI" rule to every name, subtitle and keyword field.
- Play: put "voice tracking teleprompter with captions for Reels and Shorts" naturally in the short description.

## Sources (search result listings observed 2026-10-20)
https://apps.apple.com/us/app/ai-teleprompter-app/id6759321935 · https://apps.apple.com/us/app/glidegear-ai-teleprompter-pro/id6502439587 · https://apps.apple.com/us/app/voiceprompter-ai-teleprompter/id6756851576 · https://apps.apple.com/us/app/flowprompter-ai-teleprompter/id6627338249 · https://apps.apple.com/us/app/prompty-ai-video-teleprompter/id6767272173 · https://apps.apple.com/us/app/teleprompter-ai-auto-scroll/id6739793635 · https://apps.apple.com/us/app/teleprompter-for-video/id1139307843 · https://play.google.com/store/apps/details?id=norton.five.teleprompter&hl=en_US · https://play.google.com/store/apps/details?id=com.mkapp.teleprompter&hl=en_US · https://apps.apple.com/us/app/teleprompter-for-video-foxcue/id1465706025 · https://play.google.com/store/apps/details?id=app.voiceprompter&hl=en · https://apps.apple.com/us/app/cue-teleprompter/id6795992585 · https://play.google.com/store/apps/details?id=com.builtwithme.trendtalkai · https://apps.apple.com/us/app/teleprompter-for-reels/id6794462208 · https://play.google.com/store/apps/details?id=com.reelvana.app&hl=en_US · https://apps.apple.com/us/app/creator-cam-teleprompter/id6765870055 · https://apps.apple.com/us/app/teleprompter-voice-track/id6759484297 · https://apps.apple.com/us/app/promptsmart-pro-teleprompter/id894811756 · https://apps.apple.com/us/app/promptsmart/id1526733375 · https://apps.apple.com/us/app/teleprompter-otterscroll/id6773507279 · https://play.google.com/store/apps/details?id=com.pwlapps.teleprompter&hl=en_US · https://apps.apple.com/us/app/teleprompter-ai-captions-app/id6553982252 · https://play.google.com/store/apps/details?id=bigvu.com.reporter&hl=en_US · https://play.google.com/store/apps/details?id=com.laika.kinetictypovid&hl=en_GB · https://apps.apple.com/cz/app/promptly-pro-teleprompter/id6757360688 · https://apps.apple.com/us/app/promptly/id6797143717
