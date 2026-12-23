import { Platform } from "react-native";

import { faqItems, setLanguage, strings, t, type TKey } from "../i18n";

/* F11b (founder): where videos go is "Gallery" on Android and "Photos" on iOS. */
const originalOS = Platform.OS;
const setOS = (os: "ios" | "android") => Object.defineProperty(Platform, "OS", { value: os, configurable: true });
afterEach(() => {
  setOS(originalOS as "ios");
  setLanguage("en");
});

const LANGS = [
  ["en", /Photos/, /Gallery/],
  ["he", /תמונות/, /גלריה/],
  ["es", /Fotos/, /Galería/],
  ["pt", /Fotos/, /Galeria/],
  ["fr", /Photos/, /Galerie/],
  ["de", /Fotos/, /Galerie/],
  ["ar", /«الصور»/, /«المعرض»/],
] as const;

const KEYS: TKey[] = [
  "export.saveToPhotos",
  "export.saved",
  "export.savedBefore",
  "takes.savedToPhotos",
  "preview.deleteConfirm",
];

/** Every string the app can show: t() for the keys, faqItems() for the FAQ. */
function shown(): string[] {
  const walk = (node: unknown, path: string[]): string[] =>
    typeof node === "string"
      ? [t(path.join(".") as TKey)]
      : Object.entries(node as object).flatMap(([k, v]) => (k === "faq" || /(Android|Ios)$/.test(k) ? [] : walk(v, [...path, k])));
  return [...walk(strings(), []), ...faqItems().flatMap((f) => [f.q, f.a])];
}

describe.each(LANGS)("where the video is saved (%s)", (lang, photos, gallery) => {
  it("says Photos on iOS and Gallery on Android", () => {
    setLanguage(lang);
    for (const key of KEYS) {
      setOS("ios");
      expect(t(key)).toMatch(photos);
      expect(t(key)).not.toMatch(gallery);
      setOS("android");
      expect(t(key)).toMatch(gallery);
      expect(t(key)).not.toMatch(photos);
    }
  });

  it("leaves no Photos wording anywhere on Android, and no Gallery wording on iOS", () => {
    setLanguage(lang);
    setOS("android");
    expect(shown().filter((s) => photos.test(s))).toEqual([]);
    expect(shown().filter((s) => gallery.test(s)).length).toBeGreaterThanOrEqual(KEYS.length + 2);
    setOS("ios");
    expect(shown().filter((s) => gallery.test(s))).toEqual([]);
  });
});

it("asks for storage access on Android (only Android 10 and older ask), Photos on iOS", () => {
  setOS("android");
  expect(t("export.photosPermission")).toBe("Allow storage access to save your video.");
  setOS("ios");
  expect(t("export.photosPermission")).toBe("Allow Photos access to save your video.");
});
