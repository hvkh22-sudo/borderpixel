import { Platform } from "react-native";

import { faqItems, setLanguage, strings, t, type TKey } from "../i18n";

/* Founder, 2026-12-27: on an iPad no text says "phone". The dictionaries keep "phone"; t() and faqItems() swap the word. */
const original = { OS: Platform.OS, isPad: (Platform as { isPad?: boolean }).isPad };
const setDevice = (os: "ios" | "android", isPad: boolean) => {
  Object.defineProperty(Platform, "OS", { value: os, configurable: true });
  Object.defineProperty(Platform, "isPad", { value: isPad, configurable: true });
};
afterEach(() => {
  setDevice(original.OS as "ios", original.isPad === true);
  setLanguage("en");
});

const PHONE: Record<string, RegExp> = {
  en: /\bphone/i,
  he: /טלפון/,
  es: /tel[eé]fono|m[oó]vil|celular/i,
  pt: /telefone|celular|telem[oó]vel/i,
  fr: /t[eé]l[eé]phone|portable|mobile/i,
  de: /handy|telefon|smartphone/i,
  ar: /هاتف|جوال|موبايل/,
};
// "microphone" (en, fr) and "Mikrofon" hold the word without meaning the device.
const withoutMic = (s: string) => s.replace(/micro(phone|fone|fon)/gi, "");

/** Every string the app can show: t() for the keys, faqItems() for the FAQ. */
function shown(): string[] {
  const walk = (node: unknown, path: string[]): string[] =>
    typeof node === "string"
      ? [t(path.join(".") as TKey)]
      : Object.entries(node as object).flatMap(([k, v]) => (k === "faq" ? [] : walk(v, [...path, k])));
  return [...walk(strings(), []), ...faqItems().flatMap((f) => [f.q, f.a])];
}

describe.each(Object.keys(PHONE))("device wording (%s)", (lang) => {
  it("names the phone on an iPhone and never on an iPad", () => {
    setLanguage(lang);
    setDevice("ios", false);
    const onPhone = shown();
    expect(onPhone.filter((s) => PHONE[lang]!.test(withoutMic(s))).length).toBeGreaterThanOrEqual(15);
    setDevice("ios", true);
    const onPad = shown();
    expect(onPad.filter((s) => PHONE[lang]!.test(withoutMic(s)))).toEqual([]);
    // Only those texts change, and each of them now names the iPad.
    const changed = onPad.filter((s, i) => s !== onPhone[i]);
    expect(changed.length).toBe(onPhone.filter((s) => PHONE[lang]!.test(withoutMic(s))).length);
    for (const s of changed) expect(s).toMatch(lang === "he" ? /אייפד/ : /iPad/);
  });

  it("leaves Android alone, tablets included", () => {
    setLanguage(lang);
    setDevice("android", false);
    const phone = shown();
    setDevice("android", true);
    expect(shown()).toEqual(phone);
  });
});

describe("the iPad wording reads as a sentence", () => {
  beforeEach(() => setDevice("ios", true));
  const cases: [string, TKey, string][] = [
    ["en", "onboarding.privacy", "No account needed. Your scripts and videos are stored on your iPad."],
    ["en", "record.bluetoothHint", "Bluetooth headphones are connected. If Voice Follow lags or misses words, disconnect them and use the iPad’s mic."],
    ["he", "onboarding.privacy", "בלי חשבון. התסריטים והסרטונים שלכם נשמרים באייפד."],
    ["he", "takes.storageNote", "הגדלים הם של קובצי הווידאו באייפד הזה. אי אפשר לבטל מחיקה של טייק."],
    ["es", "takes.storageNote", "Los tamaños son de los archivos de vídeo en este iPad. Eliminar una toma no se puede deshacer."],
    ["pt", "onboarding.privacy", "Não precisa de conta. Seus roteiros e vídeos ficam guardados no seu iPad."],
    ["fr", "micCheck.quietDetail", "Tenez l’iPad ou le micro un peu plus près, ou vérifiez que le bon micro est connecté."],
    ["fr", "record.bluetoothHint", "Un casque Bluetooth est connecté. Si le Suivi vocal prend du retard ou saute des mots, déconnectez-le et utilisez le micro de l’iPad."],
    ["fr", "takes.storageNote", "Les tailles sont celles des fichiers vidéo sur cet iPad. La suppression d’une prise est définitive."],
    ["de", "micCheck.tip", "Tipp: Bluetooth-Earbuds klingen im Video deutlich schlechter als das Mikro deines iPads."],
    ["de", "record.bluetoothHint", "Bluetooth-Kopfhörer sind verbunden. Wenn Stimm-Tracking hinterherhinkt oder Wörter verpasst, trenne sie und nutze das iPad-Mikro."],
    ["ar", "takes.storageNote", "الأحجام هي لملفات الفيديو على هذا الـ iPad. لا يمكن التراجع عن حذف اللقطة."],
  ];
  it.each(cases)("%s %s", (lang, key, text) => {
    setLanguage(lang);
    expect(t(key)).toBe(text);
  });

  it("words the FAQ too", () => {
    setLanguage("fr");
    expect(faqItems().map((f) => f.q)).toContain("Comment transférer mes scripts sur un nouvel iPad ?");
    setLanguage("en");
    expect(faqItems().map((f) => f.q)).toContain("How do I move my scripts to a new iPad?");
  });

  it("uses English wording for a text that fell back to English", () => {
    setLanguage("xx");
    expect(t("onboarding.privacy")).toBe("No account needed. Your scripts and videos are stored on your iPad.");
  });
});
