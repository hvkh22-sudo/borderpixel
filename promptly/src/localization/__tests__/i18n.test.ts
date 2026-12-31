import { en } from "../en";
import { ar } from "../ar";
import { de } from "../de";
import { es } from "../es";
import { fr } from "../fr";
import { he } from "../he";
import {
  currentLanguage,
  formatClock,
  formatDuration,
  isRtl,
  setLanguage,
  strings,
  t,
  UI_LANGUAGES,
  type TKey,
} from "../i18n";
import { pt } from "../pt";

/** Every leaf path of a strings tree; arrays are walked by index. */
function leafPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  if (node && typeof node === "object") {
    return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
      leafPaths(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  return [];
}

function at(node: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (n, p) =>
        n && typeof n === "object"
          ? (n as Record<string, unknown>)[p]
          : undefined,
      node,
    );
}

// With a singular form ("one||many") the plural form carries the full placeholder set; a singular
// form may spell the number out ("1 script", "מילה אחת").
const placeholders = (s: string) =>
  (
    s
      .split("||")
      .pop()!
      .match(/\{\w+\}/g) ?? []
  ).sort();

describe("i18n", () => {
  afterEach(() => setLanguage("en"));

  it("translates and interpolates", () => {
    expect(t("common.done")).toBe("Done");
    expect(t("editor.stats", { words: t("common.words", { n: 12 }), duration: "5s" })).toBe(
      "12 words · ~5s",
    );
    expect(t("paywall.perMonth", {})).toBe("{price}/month");
  });

  it("words the editor count in the singular for one word", () => {
    const stats = (n: number) => t("editor.stats", { words: t("common.words", { n }), duration: "5s" });
    expect(stats(1)).toBe("1 word · ~5s");
    expect(stats(12)).toBe("12 words · ~5s");
    setLanguage("he");
    expect(stats(1)).toBe("מילה אחת · כ-5s");
  });

  // Arabic needs a dual / 3-10 plural after a number; the counted singular "{n} دقيقة" is wrong for 2-10.
  it("does not put a counted singular after 2-4 minutes in the Arabic low-storage banner", () => {
    setLanguage("ar");
    for (const n of [0, 2, 3, 4]) {
      const s = t("record.lowStorageSoon", { n });
      expect(s).toContain(String(n));
      expect(s).not.toMatch(new RegExp(`${n} دقيقة`));
    }
  });

  it("falls back to English for unknown languages", () => {
    setLanguage("xx-YY");
    expect(t("common.done")).toBe("Done");
    expect(isRtl()).toBe(false);
  });

  it("formats durations and clocks", () => {
    expect(formatDuration(42)).toBe("42s");
    expect(formatDuration(125)).toBe("2m 5s");
    expect(formatClock(65_400)).toBe("1:05");
  });

  it("translates and interpolates in Hebrew", () => {
    setLanguage("he-IL");
    expect(currentLanguage()).toBe("he");
    expect(t("common.done")).toBe("סיום");
    expect(t("editor.stats", { words: t("common.words", { n: 12 }), duration: "5 שנ׳" })).toBe(
      "12 מילים · כ-5 שנ׳",
    );
    expect(t("paywall.perMonth", { price: "₪19.90" })).toBe("₪19.90 לחודש");
    expect(formatDuration(125)).toBe("2 דק׳ 5 שנ׳");
    expect(strings().help.faq).toHaveLength(en.help.faq.length);
  });

  it("marks Hebrew as RTL, including the legacy Android code", () => {
    setLanguage("he");
    expect(isRtl()).toBe(true);
    setLanguage("iw");
    expect(currentLanguage()).toBe("he");
    expect(isRtl()).toBe(true);
    setLanguage("en-US");
    expect(isRtl()).toBe(false);
  });

  // Words that are genuinely the same as English in one language (not brand names), per language
  // so an untranslated copy in another language still fails.
  // B113: the KB / MB / GB unit symbols are the same in these languages (fr, he and ar have their own).
  const SIZE_UNITS = ["takes.sizeKb", "takes.sizeMb", "takes.sizeGb"];
  // The alert button "OK" is the usual label in pt, fr and de (es, he and ar have their own).
  const SAME_AS_ENGLISH: Partial<Record<string, string[]>> = {
    es: ["diagnostics.no", ...SIZE_UNITS],
    pt: ["prepare.portrait", "common.ok", ...SIZE_UNITS],
    fr: ["common.ok"],
    de: ["common.ok", ...SIZE_UNITS],
  };

  it.each([
    ["he", he],
    ["es", es],
    ["pt", pt],
    ["fr", fr],
    ["de", de],
    ["ar", ar],
  ] as const)(
    "has every English key in %s, with the same placeholders",
    (code, dict) => {
      const enPaths = leafPaths(en);
      expect(enPaths.length).toBeGreaterThan(100);
      expect(leafPaths(dict).sort()).toEqual([...enPaths].sort());
      for (const path of enPaths) {
        const enValue = at(en, path) as string;
        const heValue = at(dict, path);
        expect(typeof heValue).toBe("string");
        expect({ path, placeholders: placeholders(heValue as string) }).toEqual(
          { path, placeholders: placeholders(enValue) },
        );
        // Untranslated copies slip through types; only brand/platform names and empty strings may match.
        if (enValue === heValue && enValue !== "") {
          expect(
            [
              "common.pro",
              "editor.aiImprove",
              "studio.toolHints.platform",
              "paywall.title",
              "subscription.pro",
              "captions.style.bold",
              "presets.vertical",
              "presets.youtube",
              "studio.title",
              "diagnostics.aiStudio",
              // Format only ("{kind}: {verdict}"); French differs (space before the colon).
              "micCheck.lastCheckItem",
              // Format only ("{words} · ~{duration}"); the words come from common.words. he and ar differ.
              "editor.stats",
            ]
              .concat(Object.keys(en.platform).map((k) => `platform.${k}`))
              .concat(SAME_AS_ENGLISH[code] ?? []),
          ).toContain(path);
        }
      }
    },
  );
});

describe("shipped languages", () => {
  afterEach(() => setLanguage("en"));

  it("lists every language and picks each from a device tag", () => {
    expect(UI_LANGUAGES.sort()).toEqual([
      "ar",
      "de",
      "en",
      "es",
      "fr",
      "he",
      "pt",
    ]);
    for (const tag of ["es-MX", "pt-BR", "pt-PT", "fr-CA", "de-AT", "ar-EG"]) {
      setLanguage(tag);
      expect(currentLanguage()).toBe(tag.slice(0, 2));
      expect(t("common.cancel")).not.toBe("Cancel");
    }
  });

  it("mirrors the layout for Arabic only among the new languages", () => {
    setLanguage("ar");
    expect(isRtl()).toBe(true);
    for (const l of ["es", "pt", "fr", "de"]) {
      setLanguage(l);
      expect(isRtl()).toBe(false);
    }
  });

  it("keeps the FAQ the same length in every language", () => {
    for (const dict of [es, pt, fr, de, ar])
      expect(dict.help.faq).toHaveLength(en.help.faq.length);
  });
});

describe("plural forms (singular||plural)", () => {
  afterEach(() => setLanguage("en"));

  it("uses the singular form only for exactly 1", () => {
    setLanguage("en");
    expect(t("common.words", { n: 1 })).toBe("1 word");
    expect(t("common.words", { n: 0 })).toBe("0 words");
    expect(t("common.words", { n: 2 })).toBe("2 words");
    expect(t("folders.chipLabel", { name: "Work", n: 1 })).toBe(
      "Work, 1 script",
    );
    expect(t("folders.chipLabel", { name: "Work", n: 5 })).toBe(
      "Work, 5 scripts",
    );
    expect(t("home.recovered", { n: 1 })).toBe("1 unsaved take was recovered");
  });

  it("works in Hebrew, where the singular has no number", () => {
    setLanguage("he");
    expect(t("common.words", { n: 1 })).toBe("מילה אחת");
    expect(t("common.words", { n: 3 })).toBe("3 מילים");
  });

  it("reads correctly in Arabic for 2-10, where the counted singular is ungrammatical", () => {
    setLanguage("ar");
    expect(t("common.words", { n: 1 })).toBe("كلمة واحدة");
    for (const n of [2, 3, 4]) {
      const words = t("common.words", { n });
      expect(words).toContain(String(n));
      expect(words).not.toMatch(`${n} كلمة`);
    }
  });

  it("says one failed self-test check in the singular in French", () => {
    setLanguage("fr");
    const one = t("diagnostics.selfTest.summaryFail", { n: 1, total: 1 });
    expect(one).toContain("1 vérification ");
    expect(one).not.toContain("vérifications");
    expect(one).toContain("1 vérification sur 1");
    const two = t("diagnostics.selfTest.summaryFail", { n: 2, total: 5 });
    expect(two).toContain("2 vérifications sur 5");
  });

  it("never shows the separator, whatever the parameters", () => {
    const walk = (node: unknown, path: string[]): string[] =>
      typeof node === "string"
        ? node.includes("||")
          ? [path.join(".")]
          : []
        : node && typeof node === "object" && !Array.isArray(node)
          ? Object.entries(node).flatMap(([k, v]) => walk(v, [...path, k]))
          : [];
    for (const lang of ["en", "he"]) {
      setLanguage(lang);
      for (const key of walk(strings(), [])) {
        for (const n of [0, 1, 2, 11])
          expect(t(key as TKey, { n, name: "x" })).not.toContain("||");
        expect(t(key as TKey)).not.toContain("||");
      }
    }
  });
});

// ar.ts addresses nobody: no second-person pronouns, -ك/-كم possessives or imperatives (see its header).
describe("Arabic copy addresses nobody", () => {
  // Strip diacritics (harakat, shadda, sukun, superscript alef) and tatweel before matching.
  const bare = (w: string) => w.replace(/[\u064B-\u065F\u0670\u0640]/g, "");
  // Pronoun and preposition forms that only exist in the second person.
  const SECOND_PERSON = new Set([
    "أنت", "أنتم", "أنتما", "أنتن",
    "لك", "بك", "منك", "عنك", "إليك", "عليك", "معك", "لديك", "عندك", "يمكنك", "نشكرك",
    "لكم", "بكم", "منكم", "عنكم", "إليكم", "عليكم", "معكم", "لديكم", "عندكم", "يمكنكم",
  ]);
  // Common UI imperatives; buttons use verbal nouns instead ("فتح", "اختيار").
  const IMPERATIVES = new Set([
    "اضغط", "انقر", "افتح", "اختر", "اسحب", "حاول", "جرب", "أدخل", "استخدم", "اكتب", "امنح",
    "اسمح", "ألغ", "ألغه", "انتقل", "توجه", "اذهب", "احفظ", "ابدأ", "أضف", "احذف", "انتظر",
  ]);
  // Words that end in ك naturally (not a possessive), after stripping و/ف, ب/ل/ك and ال.
  // A new word that trips the check belongs here only if its final ك is part of the root.
  const NATURAL_KAF = new Set([
    "ذلك", "تلك", "هناك", "هنالك", "أولئك", "اشتراك", "مشترك", "تحريك", "تحرك", "يتحرك",
    "إمساك", "توشك", "إدراك", "شريك", "ملك", "مالك", "شبك",
  ]);
  const stripPrefixes = (w: string) => w.replace(/^[وف]?(?:[بلك]|ال|لل)?(?:ال)?/, "");

  function offences(text: string): string[] {
    return (text.match(/[\u0600-\u06FF]+/g) ?? []).map(bare).filter((w) => {
      const noConj = w.replace(/^[وف]/, "");
      if (SECOND_PERSON.has(w) || SECOND_PERSON.has(noConj)) return true;
      if (IMPERATIVES.has(w) || IMPERATIVES.has(noConj)) return true;
      // A -ك / -كم possessive on a noun ("اشتراكك", "مشترياتك", "اشتراكاتكم").
      const stem = stripPrefixes(w);
      if (stem.length < 3 || !/ك$|كم$/.test(stem)) return false;
      if (/كم$/.test(stem) && !/(ات|ت|ا|ي|ه)كم$/.test(stem)) return false; // التحكم, حكم…
      return !NATURAL_KAF.has(stem) && !NATURAL_KAF.has(stem.replace(/^ال/, ""));
    });
  }

  it("flags second-person forms and leaves natural words alone", () => {
    expect(offences("لديك خطة، لكن اشتراكك ما زال يتجدد. ألغِه حتى لا يُحصَّل منك شيء.")).toEqual([
      "لديك", "اشتراكك", "ألغه", "منك",
    ]);
    expect(offences("يمكنك فتح مشترياتك واشتراكاتكم")).toEqual(["يمكنك", "مشترياتك", "واشتراكاتكم"]);
    expect(
      offences("لذلك هناك اشتراك مشترك في تلك الإعدادات؛ وذلك لتحريك النص. التحكم ممكن كما أن ك.ب صغير."),
    ).toEqual([]);
  });

  it("uses no second-person words in any Arabic string", () => {
    const found = leafPaths(ar).flatMap((path) => {
      const words = offences(String(at(ar, path)));
      return words.length ? [`${path}: ${words.join(", ")}`] : [];
    });
    expect(found).toEqual([]);
  });
});

// A label takes its paragraph direction from its first strong character, so a Hebrew or Arabic
// value that opens with a Latin brand ("Camfident", "AI Studio", "SRT", "iOS:") is laid out
// left-to-right and reads in scrambled order. Such values start with U+200F (RLM), per plural form.
describe("RTL values that open with a Latin word", () => {
  const RLM = "\u200F";
  // Keys whose value must stay free of invisible marks (sent to a server, used in a file name or
  // compared in code). None today: every he/ar value is display-only.
  const RLM_EXEMPT = new Set<string>([]);

  /** True when the first letter (placeholders dropped) is Latin and no RLM comes before it. */
  function opensLatin(form: string): boolean {
    for (const ch of form.replace(/\{\w+\}/g, "")) {
      if (ch === RLM) return false;
      if (/\p{L}/u.test(ch)) return /\p{Script=Latin}/u.test(ch);
    }
    return false;
  }

  it("detects a Latin opening behind placeholders, digits and punctuation", () => {
    expect(opensLatin("Camfident צריכה גישה")).toBe(true);
    expect(opensLatin("{n}fps")).toBe(true);
    expect(opensLatin("  (iOS: הקלטה")).toBe(true);
    expect(opensLatin(`${RLM}Camfident צריכה גישה`)).toBe(false);
    expect(opensLatin("ה-AI לא הגיב")).toBe(false);
    expect(opensLatin("{n} דקות")).toBe(false);
    expect(opensLatin("12 · ~5")).toBe(false);
  });

  it.each([
    ["he", he],
    ["ar", ar],
  ] as const)("starts every %s value (each plural form) that opens with Latin with an RLM", (_code, dict) => {
    const found = leafPaths(dict)
      .filter((path) => !RLM_EXEMPT.has(path))
      .filter((path) => String(at(dict, path)).split("||").some(opensLatin));
    expect(found).toEqual([]);
  });
});
