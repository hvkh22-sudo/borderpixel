/**
 * B111: the landing and support pages (EN and HE) carry Open Graph and Twitter card tags, so a
 * launch post links to a page with a preview card. The card image is a 1200x630 PNG in the
 * feature-graphic style (scripts/og-image.py), and the card text promises nothing the production
 * build lacks (no AI, no captions burned into the video, no Pro display or recording options).
 */
const fs = require('fs');
const path = require('path');

const { conflicts } = require('../storeClaims');

const SITE = path.resolve(__dirname, '..', '..', '..', 'apps', 'promptly');
const BASE = 'https://hvkh22-sudo.github.io/borderpixel/apps/promptly/';
const IMAGE = 'og-image.png';

const PAGES = [
  { file: 'index.html', lang: 'en', locale: 'en_US', type: 'website' },
  { file: 'he/index.html', lang: 'he', locale: 'he_IL', type: 'website' },
  { file: 'support/index.html', lang: 'en', locale: 'en_US', type: 'website' },
  { file: 'he/support/index.html', lang: 'he', locale: 'he_IL', type: 'website' },
];

const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([a-z:-]+)="([^"]*)"/gi)].map((m) => [m[1].toLowerCase(), m[2]]));
const head = (html) => (/<head>([\s\S]*?)<\/head>/i.exec(html) ?? [])[1] ?? '';

/** og:* (property=) and twitter:* (name=) meta tags of a page's head; a repeated key fails the test. */
function socialMeta(html) {
  const out = {};
  for (const m of head(html).matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = a.property ?? a.name;
    if (!key || !/^(og|twitter):/.test(key)) continue;
    if (key in out) throw new Error(`duplicate ${key}`);
    out[key] = a.content;
  }
  return out;
}

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file) {
  const b = fs.readFileSync(file);
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(b.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25] };
}

describe('social preview card', () => {
  it('has a 1200x630 card image without alpha next to the pages', () => {
    const file = path.join(SITE, IMAGE);
    expect(fs.existsSync(file)).toBe(true);
    const { width, height, colorType } = pngSize(file);
    expect({ width, height }).toEqual({ width: 1200, height: 630 });
    expect(colorType).toBe(2); // truecolor RGB, as the Play feature graphic
    expect(fs.statSync(file).size).toBeLessThan(1024 * 1024);
  });

  describe.each(PAGES)('$file', ({ file, lang, locale, type }) => {
    const html = fs.readFileSync(path.join(SITE, file), 'utf8');
    const meta = socialMeta(html);
    const url = BASE + file.replace(/index\.html$/, '');

    it('has the Open Graph tags', () => {
      expect(html).toMatch(new RegExp(`<html[^>]*\\blang="${lang}"`));
      expect(meta['og:type']).toBe(type);
      expect(meta['og:site_name']).toBe('Camfident');
      expect(meta['og:locale']).toBe(locale);
      expect(meta['og:url']).toBe(url);
      expect(meta['og:image']).toBe(BASE + IMAGE);
      expect(meta['og:image:width']).toBe('1200');
      expect(meta['og:image:height']).toBe('630');
      for (const k of ['og:title', 'og:description', 'og:image:alt']) expect(meta[k]?.trim()).toBeTruthy();
    });

    it('offers the other language as an alternate locale', () => {
      expect(meta['og:locale:alternate']).toBe(locale === 'en_US' ? 'he_IL' : 'en_US');
    });

    it('has a large Twitter card that matches the Open Graph tags', () => {
      expect(meta['twitter:card']).toBe('summary_large_image');
      expect(meta['twitter:title']).toBe(meta['og:title']);
      expect(meta['twitter:description']).toBe(meta['og:description']);
      expect(meta['twitter:image']).toBe(meta['og:image']);
      expect(meta['twitter:image:alt']).toBe(meta['og:image:alt']);
    });

    it('uses the page title and description, in the page language', () => {
      const title = (/<title>([^<]*)<\/title>/.exec(html) ?? [])[1];
      const description = attrs((/<meta name="description"[^>]*>/.exec(html) ?? [''])[0]).content;
      expect(meta['og:title']).toBe(title);
      expect(meta['og:description']).toBe(description);
      if (lang === 'he') expect(meta['og:description']).toMatch(/[֐-׿]/);
    });

    it('promises nothing the production build lacks', () => {
      const text = { [file]: Object.values(meta).join('\n') };
      // AI stays off in the store builds whatever the AI flag says (release decision), burn-in is off.
      expect(conflicts({}, text, ['aiStudio'])).toEqual([]);
      expect(text[file]).not.toMatch(/\bstyles?\b|סגנונ/i);
    });
  });
});
