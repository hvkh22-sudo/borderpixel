/* App Store Connect field limits for the paste-ready listing in store/metadata. */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../store/metadata');
const LIMITS = { 'name.txt': 30, 'subtitle.txt': 30, 'keywords.txt': 100, 'promotional_text.txt': 170, 'description.txt': 4000 };
const locales = fs.readdirSync(ROOT).filter((d) => fs.statSync(path.join(ROOT, d)).isDirectory());

describe.each(locales)('store metadata %s', (locale) => {
  const read = (f) => fs.readFileSync(path.join(ROOT, locale, f), 'utf8').trim();

  it.each(Object.entries(LIMITS))('%s is present and within %i characters', (file, max) => {
    const text = read(file);
    expect(text.length).toBeGreaterThan(0);
    expect([...text].length).toBeLessThanOrEqual(max);
  });

  it('keywords are comma-separated without spaces or duplicates', () => {
    const words = read('keywords.txt').split(',');
    expect(words.every((w) => w.length > 0 && w === w.trim())).toBe(true);
    expect(new Set(words).size).toBe(words.length);
  });

  it('makes no AI claim while the AI service ships off', () => {
    for (const f of Object.keys(LIMITS)) expect(read(f)).not.toMatch(/\bAI\b|בינה מלאכותית/);
  });
});

describe('TestFlight "What to Test"', () => {
  const DIR = path.resolve(__dirname, '../../store/testflight');
  it.each(['en-US', 'he'])('%s is present, within 4000 characters, without AI claims', (locale) => {
    const text = fs.readFileSync(path.join(DIR, `what_to_test.${locale}.txt`), 'utf8').trim();
    expect(text.length).toBeGreaterThan(0);
    expect([...text].length).toBeLessThanOrEqual(4000);
    expect(text).not.toMatch(/\bAI\b|בינה מלאכותית/);
  });
});

describe('Google Play listing', () => {
  const DIR = path.resolve(__dirname, '../../store/play');
  const PLAY = { 'title.txt': 30, 'short_description.txt': 80, 'full_description.txt': 4000 };
  const playLocales = fs.readdirSync(DIR).filter((d) => fs.statSync(path.join(DIR, d)).isDirectory());

  it('has English and Hebrew', () => expect(playLocales.sort()).toEqual(['en-US', 'he-IL']));

  describe.each(playLocales)('%s', (locale) => {
    const read = (f) => fs.readFileSync(path.join(DIR, locale, f), 'utf8').trim();
    it.each(Object.entries(PLAY))('%s is present and within %i characters', (file, max) => {
      const text = read(file);
      expect(text.length).toBeGreaterThan(0);
      expect([...text].length).toBeLessThanOrEqual(max);
    });
    it('names Google Play, not the App Store, and makes no AI claim', () => {
      for (const f of Object.keys(PLAY)) {
        expect(read(f)).not.toMatch(/App Store|Apple/);
        expect(read(f)).not.toMatch(/\bAI\b|בינה מלאכותית/);
      }
    });
  });
});

// B7: no analytics provider ships, and Settings hides the toggle, so no listing may promise one.
describe('no opt-in analytics promise while no provider is configured', () => {
  const STORE = path.resolve(__dirname, '../../store');
  const txt = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.txt')) txt.push(p);
    }
  };
  walk(STORE);
  const eas = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../eas.json'), 'utf8'));

  it('no build profile configures an analytics provider', () => {
    for (const p of Object.values(eas.build)) expect(p.env?.EXPO_PUBLIC_ANALYTICS_PROVIDER).toBeUndefined();
  });

  it.each(txt.map((f) => path.relative(STORE, f)))('%s does not offer analytics to turn on', (rel) => {
    const text = fs.readFileSync(path.join(STORE, rel), 'utf8');
    expect(text).not.toMatch(/analytics are off unless|turn (them|it) on|usage statistics|אנליטיקה כבויה|אלא אם תפעילו/i);
  });
});

// F7 / B4: TestFlight builds the testflight profile, which ships burn-in OFF like the store build.
describe('TestFlight "What to Test" matches the store build', () => {
  const DIR = path.resolve(__dirname, '../../store/testflight');
  const { CLAIMS } = require('../storeClaims');
  it.each(['en-US', 'he'])('%s asks for no burn-in step', (locale) => {
    const text = fs.readFileSync(path.join(DIR, `what_to_test.${locale}.txt`), 'utf8');
    expect(text).not.toMatch(CLAIMS.burnIn.words);
    expect(text).not.toMatch(/burn|צריב|צרוב/i);
  });
});
