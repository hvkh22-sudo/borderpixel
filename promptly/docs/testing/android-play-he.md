# העלאה ל-Google Play (מעודכן 25.12)

**אנדרואיד לא יהיה ציבורי בשבוע הבא.** בחשבון מפתח פרטי חדש, גוגל דורשת **בדיקה סגורה עם לפחות 12
בודקים במשך 14 ימים רצופים** לפני פרסום לציבור. ככל שמתחילים אותה מוקדם, זה מתקצר. בדיקה פנימית לא
נספרת. (הכללים משתנים מדי פעם, אז כדאי לבדוק מה כתוב ב-Play Console.)

התהליך `promptly-play` ב-GitHub בונה את קובץ ה-App Bundle, ואם מבקשים גם מעלה אותו לבדיקה פנימית כטיוטה.

## שלבים
1. **חשבון מפתח:** פותחים ב-play.google.com/console (תשלום חד-פעמי, בהחלטתכם). בחשבון פרטי חדש מאמתים
   גם טלפון אנדרואיד אמיתי באפליקציית Play Console.
2. **הצהרת סוחר (האיחוד האירופי):** אותה הצהרה כמו באפל (המועד האחרון בגוגל: 1 בפברואר 2027). ההסבר:
   שלב 2 ב-`../launch/release-checklist-he.md`.
3. **אפליקציה חדשה:** שם, שפת ברירת מחדל, App ו-Free. בוחרים שם חבילה (package), למשל
   `com.example.teleprompter`. **אי אפשר לשנות אותו אחר כך.**
4. **סוד `EXPO_TOKEN` ב-GitHub** (אותו סוד כמו ב-TestFlight).
5. **בנייה:** כותבים לי "תבנה לאנדרואיד עם החבילה X". אני משנה את `.github/play-request.json`
   ל-`build` (לא `submit`: את ההעלאה הראשונה גוגל מקבלת רק ידנית). מורידים את קובץ ה-`.aab`
   מ-expo.dev ← Builds.
6. **העלאה ראשונה, ידנית** (כך גוגל דורשת): Testing ← Internal testing ← Create new release, מעלים את
   הקובץ ומוסיפים בודקים לפי מייל.
7. **טפסים ב-Play Console** ("App content" ו-"Store listing"):
   - מדיניות פרטיות: הכתובת מ-`store/play/privacy_policy_url.txt` (אחרי שהעמוד באוויר);
   - App access: הכול פתוח בלי התחברות. Ads: אין. Target audience: 13 ומעלה;
   - Content rating: `../launch/age-rating.md`. Data safety: `../launch/data-safety-android.md`;
   - Government apps / Financial features / Health: "לא";
   - הרשאות מצלמה ומיקרופון: הקלטת וידאו וזיהוי דיבור;
   - טקסטים מ-`store/play/`, אייקון 512×512, `store/play/feature-graphic.png`, ולפחות 2 צילומי מסך
     (ב-artifact של `promptly-android-e2e`, בתיקייה `e2e/play/`).
8. **בדיקה סגורה:** Testing ← Closed testing, יוצרים שחרור ומזמינים לפחות 12 בודקים (כדאי יותר, למקרה
   שמישהו פורש). כולם צריכים להצטרף ולהישאר 14 ימים רצופים.
9. **העלאות אוטומטיות:** ב-Google Cloud יוצרים Service Account עם מפתח JSON, מזמינים אותו ב-Play Console
   (Users and permissions) עם הרשאה לנהל שחרורים, ושומרים את תוכן הקובץ כסוד
   `GOOGLE_SERVICE_ACCOUNT_JSON`. לא שולחים אותו בצ'אט. אחר כך `submit` יוצר טיוטה שאתם מאשרים.
   - `submit` דורש גם את הסוד `RC_ANDROID_KEY` (שלב 10). לבנייה ראשונה לבדיקה, בלי רכישות, אפשר במקומו
     `allow_no_purchases: true`.
   - אם רק ההעלאה נכשלה, אפשר להעלות שוב את אותה בנייה לפי `build_id` (Expo שומרים אותה כ-30 יום).
     סוד שנוסף אחרי הבנייה מחייב בנייה חדשה.
   - בתור של Expo אפשר לחכות הרבה, וריצה יכולה להימשך עד 6 שעות.
10. **רכישות:** לפי "אנדרואיד" ב-`../launch/revenuecat-setup-he.md`.
11. **בקשת גישה לפרסום** (Apply for production access) אחרי 14 הימים, ואז שחרור הדרגתי לפי
    `../launch/release-day-runbook.md`.

## לנסות על טלפון אנדרואיד עכשיו, בלי Google Play
קובץ ה-APK לבדיקה מהבנייה האוטומטית: ההוראות בסעיף 0 של `founder-checklist-he.md`. זו גרסת בדיקה בלי
רכישות. לפני מעבר לגרסה מ-Google Play צריך למחוק אותה, והמחיקה מוחקת גם הקלטות ותסריטים, אז לייצא קודם.
