/* B90: dates follow the app language, not the device locale. */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

import { formatDate, formatDateTime, setLanguage } from "../i18n";

// Mid-month, midday UTC: the same month and day in every time zone the tests may run in.
const JUNE_15 = Date.UTC(2026, 5, 15, 12, 0, 0);

afterEach(() => setLanguage("en"));

describe("formatDateTime / formatDate", () => {
  it("English: English month name, year and a time", () => {
    setLanguage("en");
    expect(formatDateTime(JUNE_15)).toMatch(/Jun/);
    expect(formatDateTime(JUNE_15)).toMatch(/2026/);
    expect(formatDateTime(JUNE_15)).toMatch(/\d:\d\d/);
    expect(formatDate(JUNE_15)).toMatch(/Jun/);
    expect(formatDate(JUNE_15)).not.toMatch(/\d:\d\d/);
  });

  it("Hebrew: Hebrew month name, even when the device locale is English", () => {
    setLanguage("he");
    expect(formatDateTime(JUNE_15)).toMatch(/[\u05d0-\u05ea]/);
    expect(formatDateTime(JUNE_15)).not.toMatch(/Jun/);
    expect(formatDate(JUNE_15)).toMatch(/[\u05d0-\u05ea]/);
  });

  it("Arabic: Arabic month name with the Latin digits used everywhere else in the app", () => {
    setLanguage("ar");
    const s = formatDateTime(JUNE_15);
    expect(s).toMatch(/[\u0621-\u064a]/);
    expect(s).toMatch(/2026/);
    expect(s).not.toMatch(/[\u0660-\u0669]/);
    expect(formatDate(JUNE_15)).toMatch(/[\u0621-\u064a]/);
  });

  it("every UI language gives a non-empty string", () => {
    for (const lang of ["en", "he", "es", "pt", "fr", "de", "ar"]) {
      setLanguage(lang);
      expect(formatDateTime(JUNE_15).length).toBeGreaterThan(4);
      expect(formatDate(JUNE_15).length).toBeGreaterThan(4);
    }
  });
});

describe("screens format dates through formatDateTime/formatDate", () => {
  const appDir = join(__dirname, "../../app");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (name === "__tests__") return [];
      return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
    });

  it("no screen calls toLocaleString/DateString/TimeString without a locale", () => {
    const offenders = files(appDir)
      .filter((p) => /\.toLocale(?:Date|Time)?String\(\)/.test(readFileSync(p, "utf8")))
      .map((p) => p.slice(appDir.length + 1));
    expect(offenders).toEqual([]);
  });
});

// Bug hunt 2026-12-20: Takes storage sizes passed a raw number to t(), so German showed "12.5 MB".
describe("formatDecimal", () => {
  const { formatDecimal } = require("../i18n") as typeof import("../i18n");

  it.each([
    ["en", "12.5"],
    ["he", "12.5"],
    ["de", "12,5"],
    ["fr", "12,5"],
    ["es", "12,5"],
    ["pt", "12,5"],
    ["ar", "12.5"],
  ])("%s: 12.5 reads %s with Latin digits", (lang, want) => {
    setLanguage(lang);
    // Arabic may add direction marks around the separator; the digits stay Latin.
    expect(formatDecimal(12.5).replace(/[\u200e\u200f\u061c]/g, "")).toBe(want);
  });

  it("drops a zero fraction by default, keeps the requested digits, never groups", () => {
    setLanguage("de");
    expect(formatDecimal(2)).toBe("2");
    expect(formatDecimal(0.3, { min: 1, max: 2 })).toBe("0,3");
    expect(formatDecimal(1234.5)).toBe("1234,5");
  });

  it("no screen passes a size from sizeParts to t() unformatted", () => {
    const src = readFileSync(join(__dirname, "../../app/takes.tsx"), "utf8");
    expect(src).toMatch(/\{ n: formatDecimal\(n\) \}/);
  });
});
