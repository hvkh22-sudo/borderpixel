/**
 * Script templates (no AI): proven short-form structures with blanks in [square brackets] for
 * the creator to fill in. Original copy, one set per UI language (English fallback). Pure data
 * plus two helpers; the editor shows how many blanks are left.
 *
 * Spanish, Portuguese, French, German and Arabic live in `templateLocales/` (machine-translated,
 * pending native review).
 *
 * Hebrew: the creator speaks in the first person, so the copy uses forms that are the same for
 * every speaker (past tense, "כאן [השם שלי]", nouns) and plural imperatives for the audience.
 */

import * as ar from './templateLocales/ar';
import * as de from './templateLocales/de';
import * as es from './templateLocales/es';
import * as fr from './templateLocales/fr';
import * as pt from './templateLocales/pt';
import type { ScriptTemplate } from './templateTypes';

export type { ScriptTemplate, TemplateId } from './templateTypes';

const EN: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'Quick tip',
    description: 'One useful idea, start to finish in 30 seconds',
    targetSec: 30,
    body: `Stop [the common mistake] — do this instead.

[The tip in one sentence].

Here's why it works: [the reason, in plain words].

Try it on your next [task] and tell me how it went.`,
  },
  {
    id: 'miniStory',
    title: 'Mini story',
    description: 'A moment, a turn, and what you learned',
    targetSec: 60,
    body: `[When it happened], I [what you were doing].

Everything was fine until [the moment things changed].

I had two choices: [option one] or [option two].

I chose [your choice], and [what happened next].

What I learned: [the lesson].

If you're [in a similar situation], remember that.`,
  },
  {
    id: 'myth',
    title: 'Myth vs. fact',
    description: 'Correct a belief your audience gets wrong',
    targetSec: 45,
    body: `You've probably heard that [the myth].

It sounds right. But it isn't.

The truth is [the fact].

Here's the proof: [a number, a study or your own example].

So next time someone says [the myth], you'll know better.`,
  },
  {
    id: 'threeThings',
    title: '3 things',
    description: 'A short list people save and share',
    targetSec: 45,
    body: `Three things I wish I knew about [topic] when I started.

One: [first thing].

Two: [second thing].

Three — and this is the big one — [third thing].

Save this for later, and follow for more on [topic].`,
  },
  {
    id: 'review',
    title: 'Honest review',
    description: 'What a product does well, and where it falls short',
    targetSec: 60,
    body: `I've used [product] for [how long]. Here's my honest take.

What I love: [best thing].

What surprised me: [something unexpected].

What could be better: [the weak spot].

Who it's for: [the right buyer]. Who should skip it: [the wrong buyer].

My verdict: [one-line verdict].`,
  },
  {
    id: 'howTo',
    title: 'How-to in steps',
    description: 'Teach a task in a few clear steps',
    targetSec: 60,
    body: `Here's how to [result] in [number] steps.

Step one: [first step].

Step two: [second step].

Step three: [third step].

The part most people miss: [the common slip].

That's it. Try it and show me your result.`,
  },
  {
    id: 'launch',
    title: 'Announcement',
    description: 'Launch, event or news, with one clear next step',
    targetSec: 30,
    body: `Big news: [what is new].

It's for [who it helps], so you can [the benefit].

It's available [when and where].

[The one action you want people to take] — the link is [where the link is].`,
  },
  {
    id: 'intro',
    title: 'Introduce yourself',
    description: 'A pinned video that tells new viewers why to follow',
    targetSec: 45,
    body: `Hi, I'm [your name].

I help [who you help] with [what you help with].

I started this channel because [your reason].

Here you'll find [what you post], every [how often].

If that sounds useful, follow along — and say hi in the comments.`,
  },
];

const HE: ScriptTemplate[] = [
  {
    id: 'quickTip',
    title: 'טיפ מהיר',
    description: 'רעיון שימושי אחד, מההתחלה עד הסוף ב-30 שניות',
    targetSec: 30,
    body: `תפסיקו [הטעות הנפוצה] — תעשו את זה במקום.

[הטיפ במשפט אחד].

למה זה עובד: [הסיבה, במילים פשוטות].

נסו את זה ב[המשימה] הבאה וספרו לי איך הלך.`,
  },
  {
    id: 'miniStory',
    title: 'סיפור קצר',
    description: 'רגע, תפנית, ומה למדתם',
    targetSec: 60,
    body: `[מתי זה קרה], [מה עשיתי].

הכול היה בסדר עד [הרגע שבו משהו השתנה].

היו שתי אפשרויות: [אפשרות ראשונה] או [אפשרות שנייה].

בחרתי [הבחירה שלי], ואז [מה קרה].

מה למדתי: [הלקח].

אם גם אתם [במצב דומה], תזכרו את זה.`,
  },
  {
    id: 'myth',
    title: 'מיתוס מול עובדה',
    description: 'תיקון של אמונה נפוצה בקהל שלכם',
    targetSec: 45,
    body: `בטח שמעתם ש[המיתוס].

זה נשמע הגיוני. אבל זה לא נכון.

האמת היא ש[העובדה].

וההוכחה: [מספר, מחקר או דוגמה משלכם].

אז בפעם הבאה שמישהו יגיד ש[המיתוס], אתם כבר תדעו.`,
  },
  {
    id: 'threeThings',
    title: '3 דברים',
    description: 'רשימה קצרה ששומרים ומשתפים',
    targetSec: 45,
    body: `שלושה דברים על [הנושא] שהלוואי שמישהו היה אומר לי כשהתחלתי.

אחד: [הדבר הראשון].

שניים: [הדבר השני].

שלוש — וזה הכי חשוב — [הדבר השלישי].

שמרו את זה להמשך, ועקבו לעוד על [הנושא].`,
  },
  {
    id: 'review',
    title: 'ביקורת כנה',
    description: 'מה המוצר עושה טוב, ואיפה הוא נופל',
    targetSec: 60,
    body: `כבר [כמה זמן] ש[המוצר] אצלי. הנה הדעה הכנה שלי.

מה הכי טוב בו: [הדבר הכי טוב].

מה הפתיע אותי: [משהו לא צפוי].

מה יכול להיות טוב יותר: [נקודת החולשה].

למי זה מתאים: [הקונה הנכון]. מי יכול לוותר: [הקונה הלא נכון].

השורה התחתונה: [המסקנה במשפט].`,
  },
  {
    id: 'howTo',
    title: 'מדריך בשלבים',
    description: 'ללמד משימה בכמה שלבים ברורים',
    targetSec: 60,
    body: `ככה [התוצאה] ב-[מספר] שלבים.

שלב ראשון: [השלב הראשון].

שלב שני: [השלב השני].

שלב שלישי: [השלב השלישי].

מה שרוב האנשים מפספסים: [הטעות הנפוצה].

זהו. נסו ותראו לי את התוצאה.`,
  },
  {
    id: 'launch',
    title: 'הכרזה',
    description: 'השקה, אירוע או חדשות, עם צעד אחד ברור',
    targetSec: 30,
    body: `חדשות גדולות: [מה חדש].

זה בשביל [למי זה עוזר], כדי ש[התועלת].

זה זמין [מתי ואיפה].

[הפעולה האחת שאתם רוצים שיעשו] — הקישור [איפה הקישור].`,
  },
  {
    id: 'intro',
    title: 'היכרות',
    description: 'סרטון נעוץ שמסביר לצופים חדשים למה לעקוב',
    targetSec: 45,
    body: `היי, כאן [השם שלי].

התפקיד שלי: לעזור ל[למי] עם [במה].

פתחתי את הערוץ הזה כי [הסיבה].

כאן תמצאו [מה אני מעלה], כל [באיזו תדירות].

אם זה נשמע לכם שימושי, עקבו — ותגידו היי בתגובות.`,
  },
];

/** Keyed by the UI language codes in `src/localization/i18n.ts`. */
const TEMPLATES: Record<string, ScriptTemplate[]> = {
  en: EN,
  he: HE,
  es: es.templates,
  pt: pt.templates,
  fr: fr.templates,
  de: de.templates,
  ar: ar.templates,
};

/** Templates in the UI language; English when there are none for it. */
export function templatesFor(language: string): ScriptTemplate[] {
  return TEMPLATES[language] ?? EN;
}

export function templateById(language: string, id: string): ScriptTemplate | undefined {
  return templatesFor(language).find((t) => t.id === id);
}

/**
 * `[...]` on one line, at most 60 characters inside, no space just inside either bracket, and not a
 * Markdown link (`[text](url)`). No lookbehind, so it runs on every Hermes version.
 */
const BLANK_RE = /\[([^\s[\]](?:[^[\]\n]{0,58}[^\s[\]])?)\](?!\()/g;
const LETTER_RE = /\p{L}/u;
/** Markdown task-list markers (`- [x]`), which are a single x and nothing else. */
const CHECKBOX_RE = /^[xX]$/;

/**
 * Blanks still to fill in. Every template blank holds words, so text pasted or imported from
 * elsewhere does not count: footnotes (`[1]`), checkboxes (`[ ]`, `[x]`), Markdown links and
 * wikilinks (`[[Page]]`) have no letters, a space inside, a lone x, a `(` right after or a bracket
 * around them. A wiki-style `[citation needed]` still counts: it reads exactly like a template
 * blank (`[the myth]`).
 */
export function unfilledBlanks(body: string): string[] {
  return [...body.matchAll(BLANK_RE)]
    .filter((m) => !insideBrackets(body, m.index, m[0].length))
    .map((m) => m[1]!)
    .filter((inner) => LETTER_RE.test(inner) && !CHECKBOX_RE.test(inner));
}

/** A pair right inside another one, as in a pasted wikilink (`[[Page]]`), is not a blank. */
function insideBrackets(body: string, at: number, length: number): boolean {
  return body[at - 1] === '[' && body[at + length] === ']';
}
