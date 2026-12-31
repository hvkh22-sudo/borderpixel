/** Original sample scripts used for the first-run "Try a sample" action, one per UI language. */
import * as ar from './templateLocales/ar';
import * as de from './templateLocales/de';
import * as es from './templateLocales/es';
import * as fr from './templateLocales/fr';
import * as pt from './templateLocales/pt';
import type { SampleScript } from './templateTypes';

export type { SampleScript } from './templateTypes';

const EN: SampleScript = {
  title: 'My first Camfident video',
  body: `Hey! This is my first video recorded with a teleprompter.

Here's the trick: I'm reading this right now, but it doesn't look like it — because the words sit right under the camera.

The script scrolls at a steady pace, and I can make it faster or slower before I record.

Try it yourself: tap Record, read this out loud, and see how natural it feels.`,
};

const HE: SampleScript = {
  title: 'הסרטון הראשון שלי ב-Camfident',
  body: `היי! זה הסרטון הראשון שלי שהוקלט עם טלפרומפטר.

הנה הטריק: המילים מול העיניים שלי ממש עכשיו, אבל זה לא נראה ככה — כי הן נמצאות ממש מתחת למצלמה.

התסריט נגלל בקצב קבוע, ואפשר להאט או להאיץ אותו לפני ההקלטה.

נסו בעצמכם: הקישו על "הקלטה", קראו את זה בקול, ותראו כמה זה מרגיש טבעי.`,
};

/** Keyed by the UI language codes in `src/localization/i18n.ts`. */
const SAMPLES: Record<string, SampleScript> = {
  en: EN,
  he: HE,
  es: es.sample,
  pt: pt.sample,
  fr: fr.sample,
  de: de.sample,
  ar: ar.sample,
};

/** The sample in the UI language; English when there is none for it. */
export function sampleScriptFor(language: string): SampleScript {
  return SAMPLES[language] ?? EN;
}

/** The language `sampleScriptFor(language)` is written in: `language` when it has a sample, else 'en'. */
export function sampleLanguageFor(language: string): string {
  return SAMPLES[language] ? language : 'en';
}

/**
 * The language of the sample `body` is, unedited, or null for any other text. Lets Prepare tell the
 * sample from the script itself: a route param does not survive Retake (dismissTo drops it).
 */
export function sampleLanguageOf(body: string): string | null {
  const text = body.trim();
  for (const [language, sample] of Object.entries(SAMPLES)) if (sample.body.trim() === text) return language;
  return null;
}

/** English sample (kept for callers and tests that expect it). */
export const SAMPLE_SCRIPT = EN;
