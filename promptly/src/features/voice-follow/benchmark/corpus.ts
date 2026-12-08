/**
 * Sentence banks for the Voice Follow benchmark (benchmark/harness.ts). Short-form creator lines in
 * English and Hebrew. Numbers are written as digits in the script; `NUMBER_WORDS` gives how a
 * speaker says them, so the benchmark can test "script says 25, recognizer hears twenty five".
 * Test-only: nothing in the app imports this folder.
 */

export type BenchLanguage = 'en' | 'he';

export const SENTENCES: Record<BenchLanguage, string[]> = {
  en: [
    'Hey everyone, welcome back to the channel.',
    'Today I want to show you three simple habits that changed how I record.',
    'First, write your script before you hit record.',
    'It sounds obvious, but most creators skip this step.',
    'Second, read it out loud once before the real take.',
    'You will hear the parts that feel awkward right away.',
    'Third, keep every take short and focused.',
    'Short takes are easier to fix and easier to edit.',
    'I tried this for 30 days and my videos got better.',
    'It took me 15 minutes to film what used to take an hour.',
    'Here are 3 mistakes I see beginners make all the time.',
    'The first mistake is looking at the screen instead of the lens.',
    'Your viewers can tell when you are reading.',
    'Put the text right under the camera and slow down.',
    'The second mistake is talking too fast.',
    'Take a breath at the end of every sentence.',
    'The last mistake is waiting for the perfect moment.',
    'There is no perfect moment, there is only the next video.',
    'If you only remember one thing, remember this.',
    'Consistency beats talent when nobody is watching yet.',
    'Post 5 videos a week for a month and look at your numbers.',
    'Most people quit after 7 days, so you are already ahead.',
    'Lighting matters more than the camera you use.',
    'Face a window and turn off the lights behind you.',
    'Sound matters even more than lighting.',
    'A cheap microphone close to your mouth beats an expensive one far away.',
    'Hook your viewer in the first 2 seconds.',
    'Ask a question or show the result first.',
    'Then explain how you got there step by step.',
    'Cut every sentence that does not move the story forward.',
    'Captions help people who watch without sound.',
    'Almost 80 percent of viewers start with the sound off.',
    'Keep the captions away from the bottom of the screen.',
    'End with one clear call to action.',
    'Tell people exactly what to do next.',
    'Follow for more tips like this one.',
    'Leave a comment with your biggest question.',
    'I read every single comment, so ask away.',
    'See you in the next video, and keep recording.',
    'Save this video so you can try it tomorrow.',
  ],
  he: [
    'היי לכולם, ברוכים הבאים לערוץ.',
    'היום אני רוצה להראות לכם שלושה הרגלים פשוטים ששינו את הדרך שבה אני מצלם.',
    'קודם כל, תכתבו את התסריט לפני שאתם לוחצים על הקלטה.',
    'זה נשמע מובן מאליו, אבל רוב היוצרים מדלגים על השלב הזה.',
    'שנית, תקראו אותו בקול פעם אחת לפני הטייק האמיתי.',
    'אתם תשמעו מיד את החלקים שנשמעים מוזר.',
    'שלישית, תשמרו על כל טייק קצר וממוקד.',
    'טייקים קצרים קל יותר לתקן וקל יותר לערוך.',
    'ניסיתי את זה 30 ימים והסרטונים שלי השתפרו.',
    'לקח לי 15 דקות לצלם את מה שפעם לקח שעה.',
    'הנה 3 טעויות שאני רואה אצל מתחילים כל הזמן.',
    'הטעות הראשונה היא להסתכל על המסך במקום על העדשה.',
    'הצופים שלכם מרגישים כשאתם מקריאים.',
    'שימו את הטקסט ממש מתחת למצלמה ותאטו.',
    'הטעות השנייה היא לדבר מהר מדי.',
    'קחו נשימה בסוף כל משפט.',
    'הטעות האחרונה היא לחכות לרגע המושלם.',
    'אין רגע מושלם, יש רק את הסרטון הבא.',
    'אם אתם זוכרים רק דבר אחד, תזכרו את זה.',
    'התמדה מנצחת כישרון כשאף אחד עוד לא צופה.',
    'תעלו 5 סרטונים בשבוע במשך חודש ותסתכלו על המספרים.',
    'רוב האנשים מוותרים אחרי 7 ימים, אז אתם כבר מקדימים.',
    'תאורה חשובה יותר מהמצלמה שאתם משתמשים בה.',
    'תעמדו מול חלון ותכבו את האורות שמאחוריכם.',
    'הסאונד חשוב אפילו יותר מהתאורה.',
    'מיקרופון זול קרוב לפה עדיף על מיקרופון יקר רחוק.',
    'תתפסו את הצופה ב-2 השניות הראשונות.',
    'תשאלו שאלה או תראו את התוצאה קודם.',
    'אחר כך תסבירו איך הגעתם לשם צעד אחרי צעד.',
    'תמחקו כל משפט שלא מקדם את הסיפור.',
    'כתוביות עוזרות לאנשים שצופים בלי סאונד.',
    'כמעט 80 אחוז מהצופים מתחילים עם הסאונד כבוי.',
    'תרחיקו את הכתוביות מהחלק התחתון של המסך.',
    'תסיימו עם קריאה אחת ברורה לפעולה.',
    'תגידו לאנשים בדיוק מה לעשות עכשיו.',
    'תעקבו לעוד טיפים כמו זה.',
    'תשאירו תגובה עם השאלה הכי גדולה שלכם.',
    'אני קורא כל תגובה, אז תשאלו.',
    'נתראה בסרטון הבא, ותמשיכו להקליט.',
    'תשמרו את הסרטון הזה כדי לנסות מחר.',
  ],
};

/** How a speaker says each number used in the banks (the recognizer may write it either way). */
export const NUMBER_WORDS: Record<BenchLanguage, Record<string, string>> = {
  en: { '2': 'two', '3': 'three', '5': 'five', '7': 'seven', '15': 'fifteen', '30': 'thirty', '80': 'eighty' },
  he: { '2': 'שתי', '3': 'שלוש', '5': 'חמישה', '7': 'שבעה', '15': 'חמש עשרה', '30': 'שלושים', '80': 'שמונים' },
};

/** Words a speaker adds that are not in the script. */
export const FILLERS: Record<BenchLanguage, string[]> = {
  en: ['um', 'uh', 'like', 'so', 'you know', 'okay'],
  he: ['אממ', 'אה', 'כאילו', 'בקיצור', 'יאללה', 'נו'],
};

/** Short ad-lib phrases (said between sentences, not in the script). */
export const ADLIBS: Record<BenchLanguage, string[]> = {
  en: ['honestly this one surprised me', 'wait let me say that again', 'I love this part', 'trust me on this', 'okay here is the thing'],
  he: ['בכנות זה הפתיע אותי', 'רגע אני אגיד את זה שוב', 'אני אוהב את החלק הזה', 'תסמכו עליי בזה', 'טוב אז ככה'],
};

/** Typical recognizer confusions (script word → what is heard). */
export const CONFUSIONS: Record<BenchLanguage, Record<string, string>> = {
  en: { write: 'right', hour: 'our', their: 'there', two: 'to', for: 'four', know: 'no', one: 'won', see: 'sea', read: 'red', by: 'buy' },
  he: { אותו: 'אותה', שלכם: 'שלכן', לפני: 'לפנים', אתם: 'אתן', קצר: 'קצרה', כל: 'קול', יותר: 'יותרת', מדי: 'מידי', עכשיו: 'עכשו', הזה: 'הזאת' },
};
