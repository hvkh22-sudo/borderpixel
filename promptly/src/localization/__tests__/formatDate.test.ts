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
  // Screens owned by other work items that still call toLocale*() without a locale (B90 follow-up).
  const PENDING = new Set(["take/[id].tsx", "studio.tsx", "settings/diagnostics.tsx", "settings/subscription.tsx"]);
  const appDir = join(__dirname, "../../app");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name);
      if (name === "__tests__") return [];
      return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p] : [];
    });

  it("no screen calls toLocaleString/DateString/TimeString without a locale", () => {
    const offenders = files(appDir)
      .filter((p) => !PENDING.has(p.slice(appDir.length + 1)))
      .filter((p) => /\.toLocale(?:Date|Time)?String\(\)/.test(readFileSync(p, "utf8")))
      .map((p) => p.slice(appDir.length + 1));
    expect(offenders).toEqual([]);
  });
});
