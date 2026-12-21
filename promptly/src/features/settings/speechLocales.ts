/**
 * Speech-recognition locales offered in Settings. The current choice (by default the device
 * locale, e.g. he-IL on a Hebrew phone) is always listed so it shows as selected and can be
 * picked again; Hebrew is offered alongside English, and the speech locale of the UI language
 * (e.g. fr-FR for a French UI) is listed right after the current one.
 */
import { getLocales } from 'expo-localization';

const BASE_LOCALES = ['en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IN', 'he-IL'];

/** Region used when the device reports a bare language (the iOS Simulator reports "he"). */
const DEFAULT_REGION: Record<string, string> = { he: 'IL', en: 'US', es: 'ES', pt: 'BR', fr: 'FR', de: 'DE', ar: 'SA' };

/** Region implied by a Chinese script subtag when the tag has none ("zh-Hant" → zh-TW). */
const SCRIPT_REGION: Record<string, string> = { HANS: 'CN', HANT: 'TW' };

/**
 * Normalizes a locale tag for speech recognition: "iw" → "he" (older Android/Java), "_" → "-",
 * upper-case region, and a default region for a bare language ("he" → "he-IL"), which the
 * recognizers expect. A script subtag is dropped ("zh-Hans-CN" → "zh-CN", "sr-Latn-RS" →
 * "sr-RS"): iOS only accepts its exact supported locales. Older builds stored it upper-cased
 * ("zh-HANS-CN"), so any 4-letter subtag counts as a script and those values are repaired too.
 */
export function canonicalSpeechLocale(tag: string): string {
  const [lang = '', ...rest] = tag.replace(/_/g, '-').split('-').filter(Boolean);
  const code = lang.toLowerCase() === 'iw' ? 'he' : lang.toLowerCase();
  const first = rest[0] ?? '';
  const script = /^[a-z]{4}$/i.test(first) ? first.toUpperCase() : '';
  // After a script only the subtag right behind it can be a region; extensions ("-u-ca-chinese") are dropped.
  const next = rest[1] ?? '';
  const subtags = script ? (/^([a-z]{2}|\d{3})$/i.test(next) ? [next] : []) : rest;
  const fallback = (code === 'zh' && SCRIPT_REGION[script]) || DEFAULT_REGION[code];
  const region = subtags.length ? subtags.map((p) => p.toUpperCase()) : fallback ? [fallback] : [];
  return [code, ...region].join('-');
}

/** The device's locale as a speech locale: the default before the user picks one. */
export function deviceSpeechLocale(): string {
  return canonicalSpeechLocale(getLocales()[0]?.languageTag ?? 'en-US');
}

export function speechLocaleOptions(current: string, uiLanguage: string): string[] {
  const preferred = uiLanguage && uiLanguage !== 'en' ? [canonicalSpeechLocale(uiLanguage)] : [];
  const out: string[] = [];
  for (const tag of [canonicalSpeechLocale(current), ...preferred, ...BASE_LOCALES]) {
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}
