# Store listing draft (not final — name, claims and prices need founder approval)

> **Updated 2026-12-13 (founder approved the privacy wording):** this copy is for the launch build, where
> AI Script Studio and caption burn-in are both off. So the listing does not mention AI or burned-in
> captions: captions are made on the phone and exported as an SRT file next to the video. AI Script Studio
> is planned for a later version; add it to the listing only in the build that turns it on.
> The submitted texts live in `store/metadata/*` and `store/play/*` (checked by `node scripts/storeClaims.js`).

**Name:** Promptly (working name — conflicts exist; see research/market-positioning.md §5)
**Subtitle (iOS, ≤ 30 chars):** Teleprompter that follows you
**Short description (Play, ≤ 80 chars):** Teleprompter that follows your voice. Record, add captions, export in minutes.

**Description**
Read your script naturally while you record — Promptly puts your words right under the camera and
keeps them out of your video.

• Paste or write a script, start from a template, or import a .txt or .md file
• Manual, timed, or Voice Follow scrolling that moves as you speak
• Record in 1080p with countdown, mirror mode and adjustable text
• Captions made on your device, matched to your script — edit them, then export them as an SRT file
  alongside the video
• No account needed. Your scripts and videos are stored on your phone.
• Free to record and export without a watermark. Voice Follow is free for your first 10 takes; Pro unlocks it without limits.

Claims to verify before use: "follows your voice" (device tests), "made on your device" (captions use
on-device recognition only; where the language has no on-device model the app says so instead; Voice
Follow may use Apple's or Google's servers, so the listing makes no on-device claim for it), "no
watermark" (true by design). "Stored on your phone" also covers phone backups (iCloud, Android backup),
which the privacy policy discloses. Caption styles and word highlight are free (founder decision F7,
2026-12-13) and, with burn-in off in every store build, show only in the in-app preview, so the
listing does not mention them; Pro is sold as unlimited Voice Follow only. "No usage analytics": no
analytics provider ships, and Settings hides the analytics toggle until one is configured.

**Subscription disclosure:** price, period, auto-renewal, cancellation at least 24 h before renewal,
management in account settings, links to Terms and Privacy (required by both stores).

**Screenshots plan (real app captures only):** 1 Camera with prompter, 2 Voice Follow highlight,
3 Captions editor, 4 Script editor (was "AI Studio draft"; not for the launch build, AI is off), 5 Library,
6 Export.

**Where each screenshot comes from (DRAFT, 2026-11-01):**

| # | Screen | Source | Notes |
|---|--------|--------|-------|
| 1 | Camera + prompter | Phone only | Simulator/emulator cameras show a test pattern; needs a real person on camera. |
| 2 | Voice Follow highlight | Phone only | Needs real speech; record the screen while reading. |
| 3 | Captions editor | Phone (Android emulator possible) | Emulator flow 04 reaches it, but with test-pattern video. |
| 4 | Script editor (AI Studio draft only in a later AI build) | CI or phone | The AI Studio screenshot needs the AI service on (founder approval for spend) and must not be used for the AI-off launch build. |
| 5 | Library | CI or phone | CI tour (flow 08) captures Home/Editor in light, dark, large text and Hebrew; Library needs sample scripts. |
| 6 | Export | Phone | The share sheet is system UI. |

Required sizes to check at submission time: App Store needs the largest current iPhone size set; Google
Play phone screenshots 16:9 or 9:16, min 320 px. CI screenshots are simulator/emulator size and are for
layout review, not for upload.


**Preview video concept:** 15 s: paste → record with Voice Follow (split-screen showing final video has
no text) → captions → share sheet.

---

## Hebrew listing draft (he-IL, App Store + Google Play) — same approvals needed

Terms follow the in-app glossary in `src/localization/he.ts` (תסריט, טייק, הקלטה, מעקב קולי,
כתוביות, ייצוא, מינוי). Addressing: plural, gender-neutral, as in the app.

**Subtitle (iOS, ≤ 30 chars):** טלפרומפטר שעוקב אחרי הקול שלכם
**Short description (Play, ≤ 80 chars):** טלפרומפטר שעוקב אחרי הקול שלכם. מקליטים, מוסיפים כתוביות ומייצאים בדקות.

**Description**
קוראים את התסריט בטבעיות תוך כדי הקלטה — Promptly מציגה את המילים ממש מתחת למצלמה, והן אף פעם
לא נכנסות לסרטון.

• מדביקים או כותבים תסריט, מתחילים מתבנית, או מייבאים קובץ ‎.txt או ‎.md
• גלילה ידנית, בקצב קבוע או במעקב קולי שמתקדם יחד עם הדיבור שלכם
• הקלטה ב-1080p עם ספירה לאחור, מצב מראה וטקסט מתכוונן
• כתוביות שנוצרות במכשיר ומותאמות לתסריט — עריכה וייצוא כקובץ SRT לצד הסרטון
• בלי חשבון. התסריטים והסרטונים שלכם נשמרים בטלפון.
• הקלטה וייצוא בחינם בלי סימן מים. מעקב קולי חינם ל-10 הטייקים הראשונים, ו-Pro פותח אותו ללא הגבלה.

Claims to verify before use (Hebrew-specific): Hebrew speech recognition for מעקב קולי and כתוביות
works on the device and language combinations we state ("נוצרות במכשיר" depends on platform and
on-device Hebrew support). Native-speaker review of this copy before submission.

**Subscription disclosure (he):** מחיר, תקופה, חידוש אוטומטי, אפשרות ביטול לפחות 24 שעות לפני
מועד החידוש, ניהול בהגדרות החשבון בחנות, וקישורים לתנאי השימוש ולפרטיות.
