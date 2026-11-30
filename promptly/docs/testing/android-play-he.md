# העלאה ל-Google Play (בדיקה פנימית): מה אתה צריך לעשות

ה-workflow `promptly-play` בונה את קובץ ה-App Bundle, ואם מבקשים גם מעלה אותו למסלול הבדיקה הפנימית כטיוטה. אין בו תשלום, וזה לא פרסום לציבור.

## פעם אחת
1. **חשבון מפתח ב-Google Play Console.** פותחים אותו ב-play.google.com/console. דמי הרישום חד-פעמיים (תשלום, ולכן החלטה שלך).
2. **יוצרים אפליקציה חדשה** ב-Play Console:
   - בוחרים שם (טיוטה), שפה ברירת מחדל, App ו-Free.
   - הרכישות הן בתוך האפליקציה, אז ההורדה עצמה חינמית.
3. **בוחרים שם חבילה** (package). זו החלטה סופית, ואי אפשר לשנות אותה אחר כך. למשל `com.yourname.teleprompter`.
4. **מוודאים שיש סוד `EXPO_TOKEN` ב-GitHub.** אם הגדרת אותו בשביל TestFlight, הוא כבר קיים.

## העלאה ראשונה (חייבת להיות ידנית)
גוגל מקבלת את ההעלאה הראשונה של אפליקציה חדשה רק דרך האתר.

1. ב-GitHub: Actions › promptly-play › Run workflow.
2. ממלאים את שם החבילה ומשאירים את submit כבוי.
3. בסוף הריצה נכנסים ל-expo.dev › הפרויקט › Builds, ומורידים את קובץ ה-`.aab`.
4. ב-Play Console: Testing › Internal testing › Create new release. מעלים את הקובץ ומוסיפים בודקים לפי כתובת מייל.

## העלאות הבאות (אוטומטיות)
1. ב-Google Cloud יוצרים Service Account ומורידים את מפתח ה-JSON שלו.
2. ב-Play Console › Users and permissions מזמינים את המייל של ה-Service Account, עם הרשאה לנהל שחרורים.
3. שומרים את תוכן קובץ ה-JSON כסוד ב-GitHub בשם `GOOGLE_SERVICE_ACCOUNT_JSON`. לא שולחים אותו בצ'אט.
4. מריצים את ה-workflow כש-submit דולק. השחרור נוצר כטיוטה, ואתה זה שמאשר אותו ב-Play Console.

## מה מוכן בשבילך בריפו
- **טקסטים לחנות:** `store/play/en-US` ו-`store/play/he-IL`.
- **תמונת Feature graphic:** `store/play/feature-graphic.png`.
- **צילומי מסך מהאמולטור:** ב-artifact של `promptly-android-e2e`, בתיקייה `e2e/play/`.
- **טיוטת תשובות ל-Data safety:** `docs/launch/data-safety-android.md`. בגרסה הראשונה רלוונטיות רק השורות של RevenueCat.
- **טיוטת דירוג תוכן:** `docs/launch/age-rating.md`.
