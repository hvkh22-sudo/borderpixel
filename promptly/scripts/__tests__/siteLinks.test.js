/**
 * B40: the support site (../apps/promptly, served by GitHub Pages) has an English and a Hebrew support
 * page. Every relative link must resolve to a file in the repo (a folder means its index.html), every
 * hreflang alternate must point at a page in that language that links back, and the two support pages
 * must answer the same questions (same FAQ ids).
 */
const fs = require('fs');
const path = require('path');

const SITE = path.resolve(__dirname, '..', '..', '..', 'apps', 'promptly');

function htmlFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...htmlFiles(p));
    else if (p.endsWith('.html')) out.push(p);
  }
  return out;
}

const read = (file) => fs.readFileSync(file, 'utf8');
const rel = (file) => path.relative(SITE, file).split(path.sep).join('/');

/** The file a relative URL points at, as GitHub Pages serves it (a folder serves its index.html). */
function target(fromFile, url) {
  const clean = url.split('#')[0].split('?')[0];
  const p = path.resolve(path.dirname(fromFile), clean || path.basename(fromFile));
  return clean === '' || clean.endsWith('/') || (fs.existsSync(p) && fs.statSync(p).isDirectory()) ? path.join(p, 'index.html') : p;
}

const isRelative = (url) => !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([a-z-]+)="([^"]*)"/gi)].map((m) => [m[1].toLowerCase(), m[2]]));
const pageLang = (html) => (/<html[^>]*\blang="([^"]+)"/i.exec(html) ?? [])[1];
const alternates = (html) =>
  [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => attrs(m[0])).filter((a) => a.rel === 'alternate' && a.hreflang);
const faqIds = (html) => [...html.matchAll(/<h2\b[^>]*\bid="([^"]+)"/gi)].map((m) => m[1]).filter((id) => id !== 'contact');

const PAGES = htmlFiles(SITE);
const EN_SUPPORT = path.join(SITE, 'support', 'index.html');
const HE_SUPPORT = path.join(SITE, 'he', 'support', 'index.html');

describe('support site links', () => {
  it('has a Hebrew support page next to the English one', () => {
    expect(PAGES).toContain(EN_SUPPORT);
    expect(PAGES).toContain(HE_SUPPORT);
    const he = read(HE_SUPPORT);
    expect(pageLang(he)).toBe('he');
    expect(he).toMatch(/<html[^>]*\bdir="rtl"/);
  });

  it.each(PAGES.map(rel))('%s: every relative href and src resolves to a file', (page) => {
    const file = path.join(SITE, page);
    const html = read(file);
    const urls = [...html.matchAll(/\b(?:href|src)="([^"]+)"/gi)].map((m) => m[1]).filter(isRelative);
    const missing = urls.filter((u) => !fs.existsSync(target(file, u)));
    expect(missing).toEqual([]);
  });

  it.each(PAGES.map(rel))('%s: hreflang alternates point at pages in that language that link back', (page) => {
    const file = path.join(SITE, page);
    const html = read(file);
    for (const alt of alternates(html)) {
      const other = target(file, alt.href);
      expect({ page, href: alt.href, exists: fs.existsSync(other) }).toEqual({ page, href: alt.href, exists: true });
      const otherHtml = read(other);
      expect(pageLang(otherHtml)).toBe(alt.hreflang);
      const back = alternates(otherHtml).filter((a) => target(other, a.href) === file);
      expect(back.map((a) => a.hreflang)).toEqual([pageLang(html)]);
    }
  });

  it('pairs the two support pages with hreflang', () => {
    const langsOf = (file) => alternates(read(file)).map((a) => [a.hreflang, rel(target(file, a.href))]);
    expect(langsOf(EN_SUPPORT)).toEqual(expect.arrayContaining([['en', 'support/index.html'], ['he', 'he/support/index.html']]));
    expect(langsOf(HE_SUPPORT)).toEqual(expect.arrayContaining([['en', 'support/index.html'], ['he', 'he/support/index.html']]));
  });

  it('answers the same questions in English and Hebrew, including the launch topics', () => {
    const en = faqIds(read(EN_SUPPORT));
    expect(new Set(en).size).toBe(en.length);
    expect(faqIds(read(HE_SUPPORT))).toEqual(en);
    for (const id of ['free-takes', 'srt', 'delete-server-data', 'ipad', 'backups', 'new-phone']) expect(en).toContain(id);
  });

  it('the Hebrew landing page sends Hebrew readers to the Hebrew support page', () => {
    const html = read(path.join(SITE, 'he', 'index.html'));
    expect(html).toMatch(/href="support\/"/);
  });
});
