/**
 * Minimal, dependency-free i18n. Each language is a `Strings`-typed dictionary.
 * Hebrew: implemented, pending native-speaker review on device. Spanish, Brazilian
 * Portuguese, French, German and Arabic: machine-translated drafts, pending native review.
 * UI language support is separate from speech/caption/AI language support.
 *
 * Per-platform wording: a key "<name>Android" next to "<name>" replaces it on Android (a FAQ entry
 * uses "aAndroid" next to "a"). Screens keep asking for "<name>"; `t()` and `faqItems()` pick.
 *
 * Per-device wording: the dictionaries say "phone". On an iPad `t()` and `faqItems()` say "iPad" instead
 * (TABLET_WORDING), so a text never names a device the reader is not holding.
 */
import { Platform } from "react-native";

import { ar } from "./ar";
import { de } from "./de";
import { en, type Strings } from "./en";
import { es } from "./es";
import { fr } from "./fr";
import { he } from "./he";
import { pt } from "./pt";

type Dict = Strings;

const dictionaries: Record<string, Dict> = { en, he, es, pt, fr, de, ar };

/**
 * The word for the phone in each language, and what replaces it on an iPad. In order: the forms whose
 * article or ending changes with the word come before the bare word.
 */
const TABLET_WORDING: Record<string, [RegExp, string][]> = {
  en: [[/\bphone\b/g, "iPad"]],
  he: [[/טלפון/g, "אייפד"]],
  es: [[/teléfono/g, "iPad"]],
  pt: [[/celular|telefone/g, "iPad"]],
  fr: [
    [/\bdu téléphone/g, "de l’iPad"],
    [/\bau téléphone/g, "à l’iPad"],
    [/\bLe téléphone/g, "L’iPad"],
    [/\ble téléphone/g, "l’iPad"],
    [/\bce téléphone/g, "cet iPad"],
    [/\bnouveau téléphone/g, "nouvel iPad"],
    [/téléphone/g, "iPad"],
  ],
  de: [[/Handys|Telefons/g, "iPads"], [/Handy|Telefon/g, "iPad"]],
  ar: [[/للهاتف/g, "للـ iPad"], [/الهاتف/g, "الـ iPad"], [/هاتف/g, "iPad"]],
};

function isTablet(): boolean {
  return Platform.OS === "ios" && Platform.isPad === true;
}

/** `text` as it reads on this device; `language` is the dictionary it came from. */
function forDevice(text: string, language: string): string {
  if (!isTablet()) return text;
  return (TABLET_WORDING[language] ?? []).reduce((s, [word, tablet]) => s.replace(word, tablet), text);
}

/** UI languages the app ships (ISO 639-1). Portuguese is written for Brazil (pt-BR). */
export const UI_LANGUAGES = Object.keys(dictionaries);

/** Languages written right-to-left; layout mirrors when one is active. */
export const RTL_LANGUAGES = new Set(["he", "ar", "fa", "ur"]);

let active: Dict = en;
let activeLanguage = "en";

/** Legacy ISO 639 codes some Android/Java versions still report. */
const LEGACY_CODES: Record<string, string> = { iw: "he", ji: "yi", in: "id" };

/** The language part of a locale tag, lower-cased ("it-IT" → "it", "iw_IL" → "he"). */
export function baseLanguage(languageCode: string): string {
  const raw = languageCode.split(/[-_]/)[0]!.toLowerCase();
  return LEGACY_CODES[raw] ?? raw;
}

export function setLanguage(languageCode: string): void {
  const code = baseLanguage(languageCode);
  activeLanguage = dictionaries[code] ? code : "en";
  active = dictionaries[activeLanguage]!;
}

/**
 * The first of the device's preferred languages that has a dictionary, else English. iOS picks the
 * app's bundle language the same way, so screens, system prompts and layout direction agree.
 */
export function preferredUiLanguage(
  languageCodes: readonly (string | null | undefined)[],
): string {
  for (const c of languageCodes) {
    if (c && dictionaries[baseLanguage(c)]) return baseLanguage(c);
  }
  return "en";
}

/** A string in every bundled language (for values stored while another language was active). */
export function allTranslations(key: TKey): string[] {
  return Object.values(dictionaries)
    .map((d) => lookup(d, key))
    .filter((v): v is string => typeof v === "string");
}

export function currentLanguage(): string {
  return activeLanguage;
}

export function isRtl(): boolean {
  return RTL_LANGUAGES.has(activeLanguage);
}

/** Whether a language (any code a device reports, legacy "iw" included) is written right-to-left. */
export function isRtlLanguage(languageCode: string): boolean {
  return RTL_LANGUAGES.has(baseLanguage(languageCode));
}

type Join<K, P> = K extends string
  ? P extends string
    ? `${K}.${P}`
    : never
  : never;
type Leaves<T> = T extends string
  ? never
  : {
      [K in keyof T]: T[K] extends string ? K : Join<K, Leaves<T[K]>>;
    }[keyof T];

export type TKey = Leaves<typeof en>;

function lookup(dict: unknown, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      dict,
    );
}

/**
 * A string may carry a singular form before `||`: "{n} word||{n} words". The first form is used
 * when the numeric `n` parameter is exactly 1, the last otherwise. Strings without `||` are unchanged.
 */
const PLURAL_SEPARATOR = "||";

export function t(key: TKey, params?: Record<string, string | number>): string {
  const android = Platform.OS === "android" ? `${key}Android` : null;
  const own =
    (android ? lookup(active, android) : undefined) ?? lookup(active, key);
  const found =
    own ?? (android ? lookup(en, android) : undefined) ?? lookup(en, key);
  if (typeof found !== "string") return key;
  let raw = forDevice(found, own === undefined ? "en" : activeLanguage);
  if (raw.includes(PLURAL_SEPARATOR)) {
    const forms = raw.split(PLURAL_SEPARATOR);
    raw = (params?.n === 1 ? forms[0] : forms[forms.length - 1]) ?? raw;
  }
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) =>
    params[name] != null ? String(params[name]) : `{${name}}`,
  );
}

/** Access non-string resources (e.g. FAQ arrays). */
export function strings(): Dict {
  return active;
}

/** The Help FAQ in the active language, worded for this platform. */
export function faqItems(): { q: string; a: string }[] {
  return active.help.faq.map((item) => ({
    q: forDevice(item.q, activeLanguage),
    a: forDevice(
      Platform.OS === "android" && "aAndroid" in item ? item.aAndroid : item.a,
      activeLanguage,
    ),
  }));
}

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  if (s < 60) return t("common.seconds", { n: s });
  return t("common.minutesSeconds", { m: Math.floor(s / 60), s: s % 60 });
}

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** BCP 47 tag for dates in the active UI language. Portuguese is written for Brazil. */
function dateLocale(): string {
  return activeLanguage === "pt" ? "pt-BR" : activeLanguage;
}

/**
 * A decimal number in the UI language: "12.5" in English, "12,5" in German, French, Spanish and
 * Portuguese. Digits stay Latin (`nu-latn`), like every other number the app shows.
 */
export function formatDecimal(
  n: number,
  digits: { min?: number; max?: number } = {},
): string {
  const { min = 0, max = 1 } = digits;
  try {
    return n.toLocaleString(`${dateLocale()}-u-nu-latn`, {
      minimumFractionDigits: min,
      maximumFractionDigits: max,
      useGrouping: false,
    });
  } catch {
    return String(n);
  }
}

/**
 * Dates follow the app language, not the device locale. Digits stay Latin (`nu-latn`) so Arabic
 * dates match every other number the app shows (durations, counters, clocks).
 */
function formatWith(ms: number, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(ms);
  try {
    return date.toLocaleString(`${dateLocale()}-u-nu-latn`, options);
  } catch {
    return date.toLocaleString();
  }
}

/** Date and time, e.g. "Jun 15, 2026, 12:00 PM" / "15 ביוני 2026, 12:00". */
export function formatDateTime(ms: number): string {
  return formatWith(ms, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** Date only, e.g. "Jun 15, 2026". */
export function formatDate(ms: number): string {
  return formatWith(ms, { year: "numeric", month: "short", day: "numeric" });
}
