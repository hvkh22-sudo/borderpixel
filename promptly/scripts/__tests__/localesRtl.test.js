/**
 * Native permission prompts in Hebrew and Arabic (locales/he.json, ar.json -> InfoPlist.strings).
 * A string whose first strong character is Latin ("Camfident ...") gets a left-to-right paragraph
 * direction in the system dialog, so the Hebrew sentence reads in scrambled order. Such values
 * start with U+200F (RLM), like the in-app dictionaries (bug hunt round 13). The app's display
 * name is a name, not a sentence, and must stay exactly "Camfident".
 */
const fs = require('fs');
const path = require('path');

const localesDir = path.join(__dirname, '..', '..', 'locales');
const NAME_KEYS = new Set(['CFBundleDisplayName', 'CFBundleName']);
const LATIN_FIRST = /^[\s\p{P}\p{N}]*\p{Script=Latin}/u;

describe.each(['he', 'ar'])('locales/%s.json', (lang) => {
  const data = JSON.parse(fs.readFileSync(path.join(localesDir, `${lang}.json`), 'utf8'));
  const entries = Object.entries(data.ios || {}).filter(([, v]) => typeof v === 'string');

  it('has permission strings to check', () => {
    expect(entries.some(([k]) => k.startsWith('NS'))).toBe(true);
  });

  it('starts no sentence with a Latin letter without a right-to-left mark', () => {
    const bad = entries.filter(([k, v]) => !NAME_KEYS.has(k) && LATIN_FIRST.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
  });

  it('keeps the display name free of direction marks', () => {
    for (const [k, v] of entries) if (NAME_KEYS.has(k)) expect(v).not.toMatch(/[\u200e\u200f]/);
  });
});
