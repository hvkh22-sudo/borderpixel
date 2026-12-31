# Support reply templates (draft 2026-12-09, updated 2026-12-13)

Short, ready-to-send answers for the most likely messages after launch, in English and Hebrew. Fill in
the `[brackets]`. The Hebrew addresses the user in plural forms so it never assumes a gender. Each
answer matches what the app does today (1.0.0 store build: AI off, captions exported as an SRT file, Voice
Follow free for 10 takes and then Pro, everything else free); update it when the app changes. Data
wording follows the privacy page (`apps/promptly/privacy/index.html:67`): data is stored on the phone,
and in the phone's backups if they are turned on.

Before replying: ask for the phone model, OS version and app version (Settings shows it) if the
message does not say. Never ask for a script, a recording or a password. If a user sends a recording,
do not keep it after the issue is closed.

---

## 1. "The script shows in my video"
**EN:** Thanks for writing. The script is drawn only on your screen; the camera records without it.
If you see the text in a video, it most likely came from a screen recording rather than from
Camfident's own record button. Could you tell me how the video was made, and your phone model? If it
was recorded with Camfident, this is a serious bug and I'll fix it first.

**HE:** תודה שכתבתם. התסריט מוצג רק על המסך, והמצלמה מקליטה בלעדיו. אם הטקסט מופיע בסרטון, כנראה
שהסרטון הוקלט בהקלטת מסך ולא בכפתור ההקלטה של האפליקציה. תוכלו לספר איך הסרטון נוצר ובאיזה טלפון?
אם הוא הוקלט באפליקציה, זו תקלה חמורה ואטפל בה ראשונה.

## 2. "Voice Follow doesn't move / loses my place"
**EN:** Voice Follow listens on your phone and moves the script as you read. A few things help: speak
the words as written; check the app language matches the script language; and on Android 13+ make
sure the speech language is installed for offline use (to check: tap the version number in Settings 5 times to open Diagnostics). If it loses
you, tap the line you're reading. Timed mode is a good fallback. Which phone and language are you using?

**HE:** מעקב קולי מקשיב בטלפון ומזיז את התסריט בזמן הקריאה. מה שעוזר: לקרוא את המילים כמו שהן כתובות;
לוודא ששפת האפליקציה היא שפת התסריט; ובאנדרואיד 13 ומעלה, לוודא ששפת הדיבור מותקנת לשימוש בלי
אינטרנט. אם הוא מאבד את המקום, אפשר להקיש על השורה שאתם קוראים. גם "בקצב קבוע" עובד טוב במקום. באיזה
טלפון ובאיזו שפה אתם משתמשים?

## 3. "Captions are wrong / missing words"
**EN:** Captions are made on your phone, and the app fixes spelling to match your script. You can edit
any line: tap it to change the text, split, merge or move it. If whole parts are missing, the phone's
speech recognizer may not support that language offline; Diagnostics (tap the version number in Settings 5 times) shows the supported
languages. Which language was the video in?

**HE:** הכתוביות נוצרות בטלפון, והאפליקציה מתקנת את הכתיב לפי התסריט. אפשר לערוך כל שורה: להקיש עליה
ולשנות את הטקסט, לפצל, לחבר או להזיז. אם חסרים חלקים שלמים, ייתכן שזיהוי הדיבור בטלפון לא תומך בשפה
הזו בלי אינטרנט. במסך האבחון (5 הקשות על מספר הגרסה בהגדרות) מופיעות השפות הנתמכות. באיזו שפה הוקלט הסרטון?

## 4. "No sound in my take"
**EN:** Sorry about that. Open the take and look for "Restore sound"; it rebuilds the sound from the
saved audio when it can. Please also check Camfident has microphone permission (phone Settings ›
Camfident). If it keeps happening, tell me your phone model and which mode you used (Timed, Manual or
Voice Follow).

**HE:** מצטערים על זה. פתחו את הטייק וחפשו "שחזור הקול". הכפתור בונה מחדש את הקול מהשמע שנשמר, כשאפשר.
כדאי גם לבדוק שלאפליקציה יש הרשאת מיקרופון (בהגדרות של הטלפון). אם זה חוזר, כתבו לי את דגם הטלפון
ובאיזה מצב הקלטתם: בקצב קבוע, ידני או מעקב קולי.

## 5. "I paid but I don't have Pro"
**EN:** Sorry for the trouble. Please open Settings › Subscription › "See Pro plans" and, on the Camfident Pro screen, tap "Restore purchases", signed
in with the same Apple ID / Google account you paid with. If Pro still doesn't show, reply with the
date of purchase and the plan; no card details are needed. I can see purchases by date and plan.

**HE:** מצטערים על התקלה. פתחו הגדרות › מינוי › "לתוכניות Pro", ובמסך Camfident Pro הקישו "שחזור רכישות", כשאתם מחוברים לאותו חשבון Apple /
Google ששילמתם ממנו. אם Pro עדיין לא מופיע, כתבו לי את תאריך הרכישה ואת סוג התוכנית. לא צריך פרטי
כרטיס.

## 6. "How do I cancel / get a refund?"
**EN:** You can cancel any time in Settings › Subscription › Manage subscription, or in your App Store
/ Google Play account. You keep Pro until the end of the period you paid for. Refunds are handled by
the store: on iPhone at reportaproblem.apple.com, on Android in Google Play › Payments & subscriptions.

**HE:** אפשר לבטל בכל זמן בהגדרות › מינוי › "ניהול המינוי", או בחשבון ה-App Store / Google Play. Pro נשאר
פעיל עד סוף התקופה ששולמה. החזר כספי מטופל על ידי החנות: באייפון ב-reportaproblem.apple.com, ובאנדרואיד
ב-Google Play › תשלומים ומינויים.

## 7. "Where is the AI script writer?"
**EN:** The AI Script Studio isn't in this first version yet; it's coming in a later update. For now,
"Start from a template" gives you 8 ready structures to fill in.

**HE:** כלי ה-AI לכתיבת תסריטים עוד לא נמצא בגרסה הראשונה. הוא יגיע בעדכון מאוחר יותר. בינתיים,
"התחלה מתבנית" נותן 8 מבנים מוכנים למילוי.

## 8. "I lost my scripts" / moving to a new phone
**EN:** Sorry to hear that. Camfident has no account, so your scripts are stored on your phone, and in
your phone's backups if you have them turned on (iCloud or a computer backup on iPhone, Google backup or
device transfer on Android). If the scripts disappeared after a reset or on a new phone, restoring that
backup can bring them back. To move them yourself, use Settings › Privacy & data › "Export my scripts" on
the old phone and "Import scripts" on the new one; nothing is overwritten. Recordings are not in that
file: export the takes you want to keep to Photos/Gallery first. On Android, the Google backup holds up
to 25 MB per app, so with recordings it may skip Camfident's data.

**HE:** מצטערים לשמוע. ל-Camfident אין חשבון, ולכן התסריטים נשמרים בטלפון, ובגיבויים של הטלפון אם הם
מופעלים אצלכם (גיבוי iCloud או גיבוי למחשב באייפון, גיבוי Google או העברה ממכשיר למכשיר באנדרואיד). אם
התסריטים נעלמו אחרי איפוס או בטלפון חדש, שחזור הגיבוי הזה יכול להחזיר אותם. כדי להעביר אותם בעצמכם:
הגדרות › פרטיות ונתונים › "ייצוא התסריטים שלי" בטלפון הישן, ואז "ייבוא תסריטים" בטלפון החדש. שום דבר
לא נדרס. ההקלטות לא נכללות בקובץ, אז קודם ייצאו לתמונות או לגלריה את הטייקים שרוצים לשמור. באנדרואיד,
הגיבוי ל-Google מוגבל ל-25MB לכל אפליקציה, כך שעם הקלטות הוא עשוי לדלג על הנתונים של Camfident.

## 9. Bug report thanks (generic)
**EN:** Thank you, this helps a lot. I've reproduced it [/ I'm looking into it] and the fix will come in
the next update. I'll write back when it's out.

**HE:** תודה רבה, זה עוזר מאוד. הצלחנו לשחזר את זה [/ אנחנו בודקים את זה], והתיקון יגיע בעדכון הבא. נכתוב
לכם כשהוא ייצא.

## 10. "My free Voice Follow takes ran out"
**EN:** Thanks for trying Voice Follow! The first 10 takes with Voice Follow are free; each recording
started with Voice Follow uses one. After that, Voice Follow is part of Camfident Pro. Everything else
is free in the current version: Manual and Timed scrolling, recording, captions, caption styles and export. Deleting your data
doesn't reset the count. If you already bought Pro, open the Camfident Pro screen and tap "Restore
purchases".

**HE:** תודה שניסיתם את המעקב הקולי! 10 הטייקים הראשונים עם מעקב קולי הם בחינם, וכל הקלטה שמתחילה עם
מעקב קולי סופרת טייק אחד. אחרי זה, מעקב קולי הוא חלק מ-Camfident Pro. כל השאר בחינם בגרסה הנוכחית: גלילה ידנית
ובקצב קבוע, הקלטה, כתוביות, סגנונות כתוביות וייצוא. מחיקת הנתונים לא מאפסת את הספירה. אם כבר קניתם
Pro, פתחו את מסך Camfident Pro והקישו "שחזור רכישות".

Before sending: the count lives in the app's key-value store and survives "Delete all my data" by
design (`src/app/record/[id].tsx` increments it when a Voice Follow take starts). Do not mention
reinstalling either way: the count is in the app's local database, so a reinstall without a backup
restore starts it again from zero. Do not offer extra free takes; there is no way to grant them.

## 11. "How do I get the captions into my video?"
**EN:** In this version, videos are exported without captions drawn on them, and the captions come as a
separate SRT file. Add captions to the take, open Export and tap "Share captions (.srt)". Then add that
file, with the same video, in an editing or posting app that accepts subtitle files (look for "import
captions" or "upload subtitles"). The timings match the exported video. Which app do you post with? I
can check whether it takes SRT files.

**HE:** בגרסה הזו הסרטונים מיוצאים בלי כתוביות עליהם, והכתוביות מגיעות בקובץ SRT נפרד. מוסיפים כתוביות
לטייק, פותחים "ייצוא" ומקישים "שיתוף הכתוביות (‎.srt)". אחר כך מוסיפים את הקובץ, יחד עם אותו סרטון,
באפליקציית עריכה או פרסום שתומכת בקובצי כתוביות (חפשו "ייבוא כתוביות" או "העלאת כתוביות"). התזמון
מתאים לסרטון שיוצא. באיזו אפליקציה אתם מפרסמים? אבדוק אם היא מקבלת קובצי SRT.

Before sending: do not promise captions inside the video in a later version; that is a founder decision
(burn-in is off in the store builds). Only name an app as accepting SRT after checking its current help
page.

## 12. "Delete my data"
**EN:** Thanks for asking. Your scripts, recordings and captions are stored on your phone, and in your
phone's backups if you have them turned on; we never receive them. To delete them, open Settings ›
Privacy & data › "Delete all my data". It keeps two things on purpose: the count of free Voice Follow
takes and the anonymous purchase ID, so purchases keep working. Videos you saved to Photos and existing
phone backups are not affected; you can delete those in Photos and in your phone's backup settings. For
anything held outside your phone, please reply with the anonymous purchase ID (Settings › Privacy & data
› "Anonymous purchase ID", tap to copy) and we will delete it within 30 days.

**HE:** תודה שפניתם. התסריטים, ההקלטות והכתוביות שלכם נשמרים בטלפון, ובגיבויים של הטלפון אם הם מופעלים
אצלכם; הם אף פעם לא מגיעים אלינו. כדי למחוק אותם: הגדרות › פרטיות ונתונים › "מחיקת כל הנתונים שלי". שני
דברים נשמרים בכוונה: מונה הטייקים החינמיים עם מעקב קולי ומזהה הרכישה האנונימי, כדי שהרכישות ימשיכו
לעבוד. סרטונים ששמרתם בתמונות וגיבויים קיימים של הטלפון לא מושפעים; אפשר למחוק אותם בתמונות ובהגדרות
הגיבוי של הטלפון. כדי למחוק נתונים שנשמרים מחוץ לטלפון, שלחו לנו בתשובה את מזהה הרכישה האנונימי (הגדרות ›
פרטיות ונתונים › "מזהה רכישה אנונימי", הקשה מעתיקה אותו) ונמחק אותם תוך 30 יום.

When the ID arrives, follow `data-deletion-runbook.md` (steps and templates A to C).
