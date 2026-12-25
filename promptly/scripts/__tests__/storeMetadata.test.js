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

  // Play's own codes (es-419 = Spanish, Latin America; ar = Arabic). Hebrew stays he-IL here; Play's
  // tools call it iw-IL (store/README.md, B95).
  it('has the app\'s seven languages', () => expect(playLocales.sort()).toEqual(['ar', 'de-DE', 'en-US', 'es-419', 'fr-FR', 'he-IL', 'pt-BR']));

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

// B29: the keyword field only adds words. Apple already indexes the name and subtitle, so repeating
// them wastes characters; guideline 2.3.7 bars packing metadata with trademarked terms.
describe('App Store keywords add new words only', () => {
  const { metadataProblems } = require('../storeClaims');
  const tokens = (s) => s.toLocaleLowerCase().split(/[\s,:–—-]+/).filter(Boolean);

  describe.each(locales)('%s', (locale) => {
    const read = (f) => fs.readFileSync(path.join(ROOT, locale, f), 'utf8').trim();
    const keywords = read('keywords.txt').split(',');

    it('repeats no whole word of the name or subtitle', () => {
      const taken = new Set([...tokens(read('name.txt')), ...tokens(read('subtitle.txt'))]);
      expect(keywords.filter((k) => taken.has(k.toLocaleLowerCase()))).toEqual([]);
    });

    it('has no trademark and no "AI"', () => {
      const rel = `store/metadata/${locale}/keywords.txt`;
      expect(metadataProblems({ [rel]: read('keywords.txt') })).toEqual([]);
    });
  });
});

// B30: the remaining App Store Connect and Play Console fields, paste-ready, equal to what the app links to.
describe('store URLs, copyright and contact', () => {
  const config = fs.readFileSync(path.resolve(__dirname, '../../src/services/config.ts'), 'utf8');
  const site = /EXPO_PUBLIC_SITE_URL \|\| '([^']+)'/.exec(config)[1];
  const fallback = (name) => {
    const m = new RegExp(`${name} \\|\\| \`\\$\\{SITE\\}([^\`]+)\``).exec(config);
    return `${site}${m[1]}`;
  };
  const { supportEmailFallback } = require('../releaseProfiles');
  const footer = /©\s*(\d{4})\s+([^<]+?)\s*</.exec(fs.readFileSync(path.resolve(__dirname, '../../../apps/promptly/index.html'), 'utf8'));
  // The landing page exists in English and Hebrew; the other languages link to the English one.
  const MARKETING = { he: `${site}/he/` };

  it('reads the defaults from config.ts and the site footer', () => {
    expect(site).toMatch(/^https:\/\//);
    expect(footer).not.toBeNull();
  });

  describe.each(locales)('App Store %s', (locale) => {
    const read = (f) => fs.readFileSync(path.join(ROOT, locale, f), 'utf8').trim();
    it('support and privacy URLs are the ones the app opens', () => {
      expect(read('support_url.txt')).toBe(fallback('EXPO_PUBLIC_SUPPORT_URL'));
      expect(read('privacy_url.txt')).toBe(fallback('EXPO_PUBLIC_PRIVACY_URL'));
    });
    it('marketing URL is the landing page in that language', () => {
      expect(read('marketing_url.txt')).toBe(MARKETING[locale] ?? `${site}/`);
    });
    it('copyright is "<year> <name>" as in the site footer, without a URL', () => {
      expect(read('copyright.txt')).toBe(`${footer[1]} ${footer[2]}`);
    });
  });

  it('Play contact details: support e-mail, website and privacy policy', () => {
    const DIR = path.resolve(__dirname, '../../store/play');
    const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').trim();
    expect(read('contact_email.txt')).toBe(supportEmailFallback(config));
    expect(read('website.txt')).toBe(`${site}/`);
    expect(read('privacy_policy_url.txt')).toBe(fallback('EXPO_PUBLIC_PRIVACY_URL'));
  });

  it('the category recommendation names a category for each store', () => {
    const md = fs.readFileSync(path.resolve(__dirname, '../../store/categories.md'), 'utf8');
    expect(md).toMatch(/App Store.*primary/is);
    expect(md).toMatch(/Google Play/);
    expect(md).toMatch(/recommendation/i);
  });
});

// B31: "What to Test" is for the build TestFlight testers get: the testflight profile, which has the
// production flags (burn-in off, no AI). It asks testers to use up the free Voice Follow takes and to
// try an iPad, and it quotes only labels the app shows.
describe('TestFlight "What to Test" fits the distributed build', () => {
  const DIR = path.resolve(__dirname, '../../store/testflight');
  const { LIMITS } = require('../../src/features/monetization/entitlements');
  const eas = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../eas.json'), 'utf8'));
  const flags = (env = {}) => Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('EXPO_PUBLIC_FLAG_') || k === 'EXPO_PUBLIC_AI_BASE_URL'));
  const leaves = (o, out = new Set()) => {
    if (typeof o === 'string') out.add(o.replace(/[‎‏]/g, ''));
    else if (o && typeof o === 'object') for (const v of Object.values(o)) leaves(v, out);
    return out;
  };
  const DICTS = { 'en-US': require('../../src/localization/en').en, he: require('../../src/localization/he').he };
  const IPAD = { 'en-US': /\biPad\b/, he: /אייפד|iPad/ };

  it('the testflight build has the same feature flags as the production build', () => {
    expect(flags(eas.build.testflight.env)).toEqual(flags(eas.build.production.env));
  });

  describe.each(Object.keys(DICTS))('%s', (locale) => {
    const text = fs.readFileSync(path.join(DIR, `what_to_test.${locale}.txt`), 'utf8');
    it(`asks testers to use up the ${LIMITS.freeVoiceFollowSessions} free Voice Follow takes and see what follows`, () => {
      expect(text).toMatch(new RegExp(`\\b${LIMITS.freeVoiceFollowSessions}\\b`));
    });
    it('asks for a check on an iPad', () => {
      expect(text).toMatch(IPAD[locale]);
    });
    it('quotes only labels that exist in the app', () => {
      const ui = leaves(DICTS[locale]);
      const quoted = [...text.matchAll(/"([^"\n]+)"/g)].map((m) => m[1].replace(/[‎‏]/g, ''));
      expect(quoted.length).toBeGreaterThan(0);
      expect(quoted.filter((q) => !ui.has(q))).toEqual([]);
    });
  });
});

// B93: the app ships seven languages, so the listing does too. es, pt-BR, fr, de and ar are machine
// translations: each folder says so in review-status.md (not a pasted field), until a native speaker
// signs it off (F15, B122).
describe('listings in the app\'s seven languages (B93)', () => {
  const PLAY = path.resolve(__dirname, '../../store/play');
  const config = fs.readFileSync(path.resolve(__dirname, '../../src/services/config.ts'), 'utf8');
  const site = /EXPO_PUBLIC_SITE_URL \|\| '([^']+)'/.exec(config)[1];
  const { LIMITS } = require('../../src/features/monetization/entitlements');
  const REVIEWED = new Set(['en-US', 'he', 'he-IL']);
  const playLocales = fs.readdirSync(PLAY).filter((d) => fs.statSync(path.join(PLAY, d)).isDirectory());
  const folders = [...locales.map((l) => ['App Store', ROOT, l, 'description.txt']), ...playLocales.map((l) => ['Google Play', PLAY, l, 'full_description.txt'])];

  it('App Store has the app\'s seven languages', () => {
    expect([...locales].sort()).toEqual(['ar-SA', 'de-DE', 'en-US', 'es-MX', 'fr-FR', 'he', 'pt-BR']);
  });

  describe.each(folders)('%s %s', (_store, dir, locale, descFile) => {
    const desc = fs.readFileSync(path.join(dir, locale, descFile), 'utf8');

    it('the description links the Terms and the Privacy policy and states the free Voice Follow takes', () => {
      expect(desc).toContain(`${site}/terms/`);
      expect(desc).toContain(`${site}/privacy/`);
      expect(desc).toMatch(new RegExp(`(^|\\D)${LIMITS.freeVoiceFollowSessions}(\\D|$)`));
      expect(desc).toMatch(/24/); // renewal: cancel at least 24 hours before the period ends
    });

    it('names its own store only', () => {
      if (_store === 'App Store') expect(desc).not.toMatch(/Google Play/);
      else expect(desc).not.toMatch(/App Store|Apple/);
    });

    const status = path.join(dir, locale, 'review-status.md');
    if (REVIEWED.has(locale)) return;
    it('is marked as a machine translation awaiting native review', () => {
      expect(fs.existsSync(status)).toBe(true);
      const md = fs.readFileSync(status, 'utf8');
      expect(md).toMatch(/machine translation/i);
      expect(md).toMatch(/native review pending/i);
    });
  });
});

// B94: Play asks for release notes on every update (500 characters per language) and the App Store
// asks for "What's New" from 1.0.1 on (4000). One template per app language: replace the [CHANGE] line
// with one line per change (or delete it for a fix-only release) and paste.
describe('release notes templates (B94)', () => {
  const DIR = path.resolve(__dirname, '../../store/release-notes');
  const LANGS = ['en', 'he', 'es', 'pt', 'fr', 'de', 'ar'];
  const { CLAIMS } = require('../storeClaims');

  it('has one template per app language', () => {
    expect(fs.readdirSync(DIR).filter((f) => f.endsWith('.txt')).sort()).toEqual(LANGS.map((l) => `${l}.txt`).sort());
  });

  describe.each(LANGS)('%s', (lang) => {
    const text = fs.readFileSync(path.join(DIR, `${lang}.txt`), 'utf8').trim();
    it('has exactly one [CHANGE] line to fill in', () => {
      expect(text.match(/\[CHANGE\]/g)).toHaveLength(1);
    });
    it('fits Play\'s 500 characters with room for the filled-in changes', () => {
      expect([...text].length).toBeLessThanOrEqual(300);
    });
    it('promises nothing the launch build leaves out (AI, burned-in captions)', () => {
      expect(text).not.toMatch(CLAIMS.aiStudio.words);
      expect(text).not.toMatch(CLAIMS.burnIn.words);
    });
  });
});

// Apple indexes each word once, and the listing may promise only what the app does: it supports
// page-turner remotes and keyboards (not any Bluetooth remote), and Pro is also a lifetime purchase.
describe('listing wording matches the app', () => {
  const PLAY = path.resolve(__dirname, '../../store/play');
  const LIFETIME = { en: /lifetime/, he: /לכל החיים/, de: /Lifetime/, es: /de por vida/, fr: /à vie/, pt: /vitalícia/, ar: /مدى الحياة/ };
  const playLocales = fs.readdirSync(PLAY).filter((d) => fs.statSync(path.join(PLAY, d)).isDirectory());
  const files = [
    ...locales.map((l) => [l, path.join(ROOT, l, 'description.txt')]),
    ...playLocales.map((l) => [l, path.join(PLAY, l, 'full_description.txt')]),
  ];

  it.each(files)('%s description: no Bluetooth remote claim, names the lifetime purchase', (locale, file) => {
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toMatch(/Bluetooth/i);
    expect(text).toMatch(LIFETIME[locale.slice(0, 2)]);
  });

  it.each(locales)('%s subtitle repeats no word of the name', (locale) => {
    const words = (f) => fs.readFileSync(path.join(ROOT, locale, f), 'utf8').trim().toLocaleLowerCase().split(/[\s,:+–—-]+/).filter(Boolean);
    const name = new Set(words('name.txt'));
    expect(words('subtitle.txt').filter((w) => name.has(w))).toEqual([]);
  });
});
