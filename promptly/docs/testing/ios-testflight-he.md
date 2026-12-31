# בדיקה באייפון דרך TestFlight והעלאת הבנייה (מעודכן 25.12)

הבנייה וההעלאה רצות אוטומטית ב-GitHub (תהליך `promptly-testflight`). **אין צורך במחשב שלכם ובקוד אימות
של Apple.** הסדר הכללי עד ההגשה: `../launch/release-checklist-he.md`.

אם סוד או שלב כבר קיימים, מדלגים. בדיקת הסודות (שלב 4) מראה מה חסר.

## שלבים
1. **טוקן של Expo (חינם):** נכנסים ל-expo.dev ← התמונה למעלה ← Account settings ← Access tokens ←
   Create token. מעתיקים את הטוקן. רואים אותו רק פעם אחת.
2. **מפתח API של App Store Connect:** ב-appstoreconnect.apple.com ← Users and Access ← Integrations ←
   App Store Connect API ← Team Keys ← ‎+‎. שם: `EAS`. הרשאה: **Admin** (בלי זה אי אפשר ליצור את אישור
   החתימה). שומרים:
   - **Key ID**, בשורה של המפתח;
   - **Issuer ID**, למעלה בעמוד;
   - קובץ ה-‎.p8 (**אפשר להוריד רק פעם אחת**).

   ובנוסף, ב-developer.apple.com ← Account ← Membership details מעתיקים את ה-**Team ID**.
3. **סודות ב-GitHub (לא בצ'אט!):** github.com/hvkh22-sudo/borderpixel ← Settings ← Secrets and variables ←
   Actions ← Secrets ← **New repository secret**, בדיוק בשמות האלה:

   | שם | ערך |
   |----|-----|
   | `EXPO_TOKEN` | הטוקן משלב 1 |
   | `ASC_KEY_ID` | ה-Key ID |
   | `ASC_ISSUER_ID` | ה-Issuer ID |
   | `ASC_KEY_P8` | כל התוכן של קובץ ה-‎.p8, כולל שורות BEGIN ו-END |
   | `APPLE_TEAM_ID` | ה-Team ID |

   להעלאה נדרש גם הסוד `RC_IOS_KEY` (שלב 9). לבנייה הראשונה לבדיקה, בלי רכישות, אפשר במקומו
   `allow_no_purchases: true`.

4. **מזהה האפליקציה ובדיקה:** ה-bundle id נקבע ב-27.12.2026: `com.borderpixel.teleprompter` (לא ניתן לשינוי
   אחרי ההעלאה הראשונה, והוא לא סוד). כותבים לי "הוספתי". אני מריץ בדיקה שמדפיסה רק "קיים / חסר / לא תקין", בלי ערכים.
   - **לפני החתימה, אצלכם (כ-3 דקות):** ב-developer.apple.com ← Account ← Identifiers ← ‎+‎ ← App IDs ← App
     רושמים את המזהה `com.borderpixel.teleprompter` (Explicit), ומסמנים ברשימת Capabilities את
     **Declared Age Range**. בלי הסימון החתימה צפויה להיכשל. ההסבר: `../launch/age-signal.md`.
5. **חתימה חד-פעמית (אצלי):** GitHub יוצר את אישור החתימה ואת הפרופיל עם המפתח. אם זה נכשל, הדרך
   החלופית היא כ-10 דקות במחשב שלכם דרך Remote Control.
6. **אפליקציה ב-App Store Connect (פעם אחת):** Apps ← ‎+‎ ← New App ← iOS. ממלאים שם:
   `Camfident Teleprompter` (אחרי בדיקת השם, שלב 4 ב-`../launch/release-checklist-he.md`; אם Apple אומרת שהשם תפוס,
   עוצרים וכותבים לי), שפה: English (U.S.), בוחרים את
   המזהה `com.borderpixel.teleprompter` מהרשימה, ממלאים SKU כלשהו ולוחצים Create. ב-App Information מעתיקים את ה-**Apple ID** (מספר)
   ושולחים לי.
7. **בנייה ראשונה והעלאה (אצלי, באישורכם):** בענן של Expo, ואחר כך Apple מעבדת את הגרסה.
   - כאן "submit" פירושו העלאה ל-TestFlight בלבד, לא הגשה לבדיקה של אפל.
   - בלי הסוד `RC_IOS_KEY` התהליך מסרב להעלות, אלא אם בבקשה כתוב `allow_no_purchases: true`. זה בסדר
     לבדיקה הראשונה בטלפון: הרכישות בבנייה הזו כבויות.
   - אם הבנייה הצליחה ורק ההעלאה נכשלה, אפשר להעלות שוב את אותה בנייה לפי `build_id`, בלי לבנות מחדש
     (Expo שומרים בנייה כ-30 יום). בנייה ישנה לא משתנה: סוד שנוסף אחריה מחייב בנייה חדשה.
   - בתוכנית החינמית של Expo התור יכול להימשך יותר משעה וחצי בשעות עומס, בנייה נעצרת אחרי 45 דקות,
     ויש 15 בניות אייפון בחודש. במק של GitHub בנייה מלאה מאפס לקחה 22 דקות, אז
     כנראה יש מספיק זמן; שם עוד לא מדדנו. אם היא נעצרת בגלל המגבלה,
     אפשר לבנות על המק של GitHub (שינוי אצלי) או לשדרג את התוכנית (בתשלום, רק באישורכם).
8. **התקנה (אצלכם):** ב-TestFlight ← Internal Testing מוסיפים את עצמכם, מתקינים את אפליקציית TestFlight
   ובודקים לפי `iphone-first-test-he.md`.
9. **הבנייה להגשה:** אחרי שהמוצרים ו-`RC_IOS_KEY` מוכנים (`../launch/revenuecat-setup-he.md`), בונים
   ומעלים שוב, **בלי** `allow_no_purchases`. בודקים שבמסך Pro יש שלוש תוכניות עם מחירים, ואז מגישים את
   אותה בנייה (שלב 12 ב-`../launch/release-checklist-he.md`).

## עלויות ופרטיות
- Apple Developer Program כבר קיים. ל-EAS Build בתוכנית החינמית יש מכסת בניות חודשית. הריפו ציבורי,
  ולכן הדקות של GitHub Actions חינם.
- הריפו והלוגים ציבוריים. הפלט של Expo עובר סינון שמסתיר שמות חשבון וצוות וכתובות מייל, ו-GitHub מסתיר
  את הסודות.
