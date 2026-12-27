/**
 * B110: the es, pt, fr, de and ar copy of the store-screenshot manifests. Every captured language
 * has a full set of headlines and sublines, a tagline and (simulator manifest) a sample script and
 * simulator locale; the machine-drafted locales are marked as awaiting native review; their
 * headlines are 30 characters or fewer. en and he are not touched by B110.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.resolve(__dirname, '..');
const load = (name) => JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8'));
const INTL = ['es', 'pt', 'fr', 'de', 'ar'];

describe.each(['manifest.json', 'manifest-simulator.json'])('%s', (name) => {
  const m = load(name);

  it('has a tagline and every shot has a headline and subline in en, he, es, pt, fr, de and ar', () => {
    for (const loc of ['en', 'he', ...INTL]) {
      expect(m.tagline[loc]).toEqual(expect.any(String));
      for (const shot of m.shots) {
        expect(shot[loc]?.headline).toEqual(expect.any(String));
        expect(shot[loc]?.subline).toEqual(expect.any(String));
      }
    }
  });

  it('marks the es, pt, fr, de and ar copy as machine drafts awaiting native review', () => {
    expect(m.native_review_pending.locales).toEqual(INTL);
    expect(m.native_review_pending.note).toMatch(/machine drafts/);
    expect(m.native_review_pending.note).toMatch(/native speaker/);
  });

  it('keeps the es, pt, fr, de and ar headlines at 30 characters or fewer', () => {
    const long = m.shots.flatMap((s) => INTL.filter((l) => [...s[l].headline].length > 30).map((l) => `${l}: ${s[l].headline}`));
    expect(long).toEqual([]);
  });
});

describe('manifest-simulator.json sample scripts', () => {
  const m = load('manifest-simulator.json');

  it('has a title and body for every language and a simulator language and locale for the intl ones', () => {
    for (const loc of ['en', 'he', ...INTL]) {
      expect(m.sample_scripts[loc].title).toEqual(expect.any(String));
      expect(m.sample_scripts[loc].body.length).toBeGreaterThan(100);
    }
    for (const loc of INTL) {
      expect(m.sample_scripts[loc].apple_languages).toMatch(new RegExp(`^${loc}-[A-Z]{2}$`));
      expect(m.sample_scripts[loc].apple_locale).toMatch(new RegExp(`^${loc}_[A-Z]{2}$`));
    }
  });

  it('a sample script holds no character that would break the Maestro -e argument (double quote, newline)', () => {
    for (const s of Object.values(m.sample_scripts)) {
      if (typeof s !== 'object') continue;
      expect(`${s.title}${s.body}`).not.toMatch(/["\n\r$`\\]/);
    }
  });
});

describe('export shot: the Google Play sizes name the Gallery', () => {
  const shot = load('manifest.json').shots.find((s) => s.file === '06-export.png');

  it.each([
    ['en', 'Photos', 'Gallery'],
    ['he', 'לתמונות', 'לגלריה'],
    ['es', 'Fotos', 'Galería'],
    ['pt', 'Fotos', 'Galeria'],
    ['fr', 'Photos', 'Galerie'],
    ['de', 'Fotos', 'Galerie'],
    ['ar', 'الصور', 'المعرض'],
  ])('%s', (loc, photos, gallery) => {
    expect(shot[loc].subline).toContain(photos);
    expect(shot[loc].sublinePlay).toContain(gallery);
    expect(shot[loc].sublinePlay).not.toContain(photos);
  });

  it('frame.py draws sublinePlay on the Play sizes', () => {
    const frame = fs.readFileSync(path.join(DIR, 'frame.py'), 'utf8');
    expect(frame).toContain('variant = "sublinePlay" if size_key.startswith("play") else');
    expect(frame).toContain('subline = copy.get(variant, copy["subline"])');
  });
});

// Founder, 2026-12-27: nothing shown on an iPad says "phone". frame.py uses sublineIpad for the iPad size.
describe('iPad captions', () => {
  const PHONE = /\bphone|טלפון|teléfono|celular|téléphone|Handy|هاتف/;
  const dir = require('path').join(__dirname, '..');
  it.each(['manifest.json', 'manifest-simulator.json'])('%s: a caption that names the phone has an iPad wording', (file) => {
    const manifest = JSON.parse(require('fs').readFileSync(require('path').join(dir, file), 'utf8'));
    const copies = manifest.shots.flatMap((shot) => Object.values(shot).filter((c) => c && typeof c === 'object' && c.subline));
    const named = copies.filter((c) => PHONE.test(`${c.headline} ${c.subline}`));
    expect(named).toHaveLength(7);
    for (const c of named) {
      expect(PHONE.test(c.headline)).toBe(false);
      expect(c.sublineIpad).toMatch(/iPad|אייפד/);
      expect(PHONE.test(c.sublineIpad)).toBe(false);
    }
    expect(copies.filter((c) => c.sublineIpad && !named.includes(c))).toEqual([]);
  });

  it('frame.py picks it for the iPad size only', () => {
    const src = require('fs').readFileSync(require('path').join(dir, 'frame.py'), 'utf8');
    expect(src).toContain('"sublineIpad" if size_key == "ios-13" else "subline"');
  });
});
