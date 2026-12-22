/**
 * Speech-recognition locales offered in Settings. The current choice (by default the device
 * locale, e.g. he-IL on a Hebrew phone) is always listed so it shows as selected; the device
 * locale (e.g. es-MX, ru-RU) comes right after it so it can be picked again after switching away;
 * then the speech locale of the UI language (e.g. fr-FR for a French UI); Hebrew is offered
 * alongside English.
 */
import { getLocales } from 'expo-localization';

import { t, type TKey } from '../../localization/i18n';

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
 * Everything from the first singleton on is dropped (Android 14+ Regional preferences report
 * "en-US-u-fw-mon"; earlier builds stored "EN-US-U-FW-MON"), and so are variants: the result is
 * language[-REGION].
 */
export function canonicalSpeechLocale(tag: string): string {
  const parts = tag.replace(/_/g, '-').split('-').filter(Boolean);
  // A singleton (u, t, x, ...) starts an extension or private-use sequence; none of it is a region.
  const singleton = parts.findIndex((p, i) => i > 0 && /^[a-z0-9]$/i.test(p));
  const [lang = '', ...rest] = singleton === -1 ? parts : parts.slice(0, singleton);
  const code = lang.toLowerCase() === 'iw' ? 'he' : lang.toLowerCase();
  const first = rest[0] ?? '';
  const script = /^[a-z]{4}$/i.test(first) ? first.toUpperCase() : '';
  // Only the subtag right after the language or script can be a region; variants are dropped.
  const next = (script ? rest[1] : first) ?? '';
  const fallback = (code === 'zh' && SCRIPT_REGION[script]) || DEFAULT_REGION[code];
  const region = /^([a-z]{2}|\d{3})$/i.test(next) ? next.toUpperCase() : fallback;
  return region ? `${code}-${region}` : code;
}

/**
 * A speech locale the recognizer accepts. iOS appends the device region to a language without
 * regional variants ("he-US" on a Hebrew phone set to the US, "en-IL"), and SFSpeechRecognizer
 * only takes an exact entry of its supported list ("language-not-supported" otherwise). Returns
 * the tag when it is supported, else the language's default region when supported ("he-US" →
 * "he-IL"), else the first supported locale of the same language, else the tag unchanged: never
 * another language. Compared in canonical form (case, "_", "iw"); an empty list (Android before 13,
 * no on-device recognizer, a failed query) means unknown and keeps the tag.
 */
export function supportedSpeechLocale(tag: string, supported: readonly string[]): string {
  if (!Array.isArray(supported) || supported.length === 0) return tag;
  const wanted = canonicalSpeechLocale(tag);
  const list = supported.filter((s) => typeof s === 'string' && s).map(canonicalSpeechLocale);
  if (list.includes(wanted)) return wanted;
  const lang = wanted.split('-')[0] ?? '';
  const region = DEFAULT_REGION[lang];
  if (region && list.includes(`${lang}-${region}`)) return `${lang}-${region}`;
  return list.find((s) => s.split('-')[0] === lang) ?? tag;
}

/** The device's locale as a speech locale: the default before the user picks one. */
export function deviceSpeechLocale(): string {
  return canonicalSpeechLocale(getLocales()[0]?.languageTag ?? 'en-US');
}

/**
 * `device` defaults to the device locale; pass a tag to override it (tests). `supported` is the
 * recognizer's locale list (recognizerLocales(): iOS only, [] when unknown). When it is known every
 * entry goes through supportedSpeechLocale ("he-US" on a Hebrew phone set to the US -> he-IL, listed
 * once), and entries of a language the recognizer lacks are dropped, so no row stores a locale that
 * fails with "language-not-supported". The current choice stays listed (mapped) so one row shows as
 * selected. An empty list keeps the options unchanged (Android).
 */
export function speechLocaleOptions(
  current: string,
  uiLanguage: string,
  device: string = deviceSpeechLocale(),
  supported: readonly string[] = [],
): string[] {
  const known = Array.isArray(supported) && supported.length > 0;
  const list = known ? supported.filter((s) => typeof s === 'string' && s).map(canonicalSpeechLocale) : [];
  const fit = (tag: string) => (known ? supportedSpeechLocale(tag, list) : tag);
  const preferred = uiLanguage && uiLanguage !== 'en' ? [canonicalSpeechLocale(uiLanguage)] : [];
  const selected = fit(canonicalSpeechLocale(current));
  const out: string[] = [selected].filter(Boolean);
  for (const tag of [canonicalSpeechLocale(device), ...preferred, ...BASE_LOCALES].map(fit)) {
    if (tag && !out.includes(tag) && (!known || list.includes(tag))) out.push(tag);
  }
  return out;
}

/**
 * A readable language name (screen readers spelled out "h e dash I L"): the full name for listed
 * locales, the language name and region code for other regions (fr-CA), the code only as a last resort.
 */
export function speechLocaleName(tag: string): string {
  const key = `settings.speechLocaleNames.${tag}` as TKey;
  const name = t(key);
  if (name !== key) return name;
  const [lang = '', ...rest] = tag.split('-');
  // Only a two-letter country is shown: "es-419" or a script subtag ("zh-Hans") would be read out as a number or code.
  const region = rest.find((p) => /^[A-Z]{2}$/.test(p));
  const langKey = `settings.speechLanguageNames.${lang}` as TKey;
  const language = t(langKey);
  if (language === langKey) return tag;
  // Region codes are the same in every language, so they are not translated.
  return region ? `${language} (${region})` : language;
}
