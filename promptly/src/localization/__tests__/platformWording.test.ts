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

/*
 * App Review 2.3.10: an iOS screen never names another mobile platform (and Android names no Apple one).
 * These keys are reached on Android only: the "os_too_old" support reason and the Android API level
 * come from Android version checks, and the audio-plan reason is chosen for Android alone.
 */
const ANDROID_ONLY: TKey[] = ["support.os_too_old", "diagnostics.androidApi", "diagnostics.planReasons.android_recognizer_owns_mic"];
const OTHER_THAN_IOS = /google|android|play store|גוגל|אנדרואיד|جوجل|غوغل|أندرويد/i;
// Case matters: a generic "app store account" is fine on Android. "אפל" must not match "אפליקציה".
const OTHER_THAN_ANDROID = /[Aa]pple|iPhone|iPad|iCloud|App Store|Screen Time|Tiempo de uso|Tiempo en pantalla|Tempo de Uso|Temps d’écran|Bildschirmzeit|אפל(?![א-ת])|זמן מסך|آبل|أبل|مدة استخدام الجهاز/;

describe.each(LANGS)("no other platform is named (%s)", (lang) => {
  it("names no Google or Android on iOS", () => {
    setLanguage(lang);
    setOS("ios");
    const androidOnly = ANDROID_ONLY.map((key) => t(key));
    expect(shown().filter((s) => OTHER_THAN_IOS.test(s) && !androidOnly.includes(s))).toEqual([]);
  });

  it("names no Apple product or store on Android", () => {
    setLanguage(lang);
    setOS("android");
    // iOS only: shown when Apple's speech recognition reports "service-not-allowed".
    const iosOnly = (["record.voiceServiceNotAllowed", "captions.errors.service_not_allowed"] as TKey[]).map((key) => t(key));
    expect(shown().filter((s) => OTHER_THAN_ANDROID.test(s) && !iosOnly.includes(s))).toEqual([]);
  });

  it("keeps the iOS permission texts free of other platforms", () => {
    const texts = Object.values((require(`../../../locales/${lang}.json`) as { ios: Record<string, string> }).ios);
    expect(texts.filter((s) => OTHER_THAN_IOS.test(s))).toEqual([]);
  });

  // Speech Recognition may run on Apple's servers, so its permission text says where speech can go.
  it("says in the speech permission text that speech can reach Apple", () => {
    const { ios } = require(`../../../locales/${lang}.json`) as { ios: Record<string, string> };
    expect(ios.NSSpeechRecognitionUsageDescription).toMatch(/Apple/);
  });

  // expo-secure-store references LAContext, so an upload without this text can be refused (ITMS-90683).
  // The app never asks for Face ID, and the text must not suggest that it does.
  it("has the Face ID text Apple requires", () => {
    const { ios } = require(`../../../locales/${lang}.json`) as { ios: Record<string, string> };
    expect(ios.NSFaceIDUsageDescription).toMatch(/Face ID/);
  });
});

it("keeps app.json's English permission texts equal to locales/en.json", () => {
  const { expo } = require("../../../app.json");
  const { ios } = require("../../../locales/en.json") as { ios: Record<string, string> };
  const plugin = expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === "expo-speech-recognition")[1];
  const own = Object.entries(expo.ios.infoPlist).filter(([key]) => key.endsWith("UsageDescription"));
  expect(own.length).toBeGreaterThanOrEqual(4);
  for (const [key, text] of own) expect([key, text]).toEqual([key, ios[key]]);
  expect(plugin.speechRecognitionPermission).toBe(ios.NSSpeechRecognitionUsageDescription);
});

it("asks for storage access on Android (only Android 10 and older ask), Photos on iOS", () => {
  setOS("android");
  expect(t("export.photosPermission")).toBe("Allow storage access to save your video.");
  setOS("ios");
  expect(t("export.photosPermission")).toBe("Allow Photos access to save your video.");
});
