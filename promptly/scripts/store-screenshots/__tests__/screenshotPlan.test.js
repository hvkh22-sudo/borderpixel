/**
 * docs/launch/screenshots-and-preview-2026-12-08.md (B25): the screenshot plan lists exactly the
 * launch shots of manifest.json, in order, with the same headlines, and promises nothing that the
 * production build does not do (no caption styles or captions inside the video).
 */
const fs = require('fs');
const path = require('path');

const { CLAIMS, conflicts } = require('../../storeClaims');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'launch', 'screenshots-and-preview-2026-12-08.md'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'store-screenshots', 'manifest.json'), 'utf8'));
const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));

/** Rows of the first table under "## 1." as arrays of trimmed cells. */
function shotRows() {
  const section = doc.split(/\n## /).find((s) => s.startsWith('1.'));
  return section
    .split('\n')
    .filter((l) => /^\|\s*\d+\s*\|/.test(l))
    .map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
}

describe('screenshot plan vs manifest.json', () => {
  it('has one row per manifest shot, in manifest order, with the same file and headlines', () => {
    const rows = shotRows();
    expect(rows).toHaveLength(manifest.shots.length);
    manifest.shots.forEach((shot, i) => {
      const [num, file, , en, he] = rows[i];
      expect(num).toBe(String(i + 1));
      expect(file).toBe(`\`${shot.file}\``);
      expect(en).toBe(shot.en.headline);
      expect(he).toBe(shot.he.headline);
    });
  });

  it('promises no caption styles, word highlighting or captions inside the video', () => {
    expect(doc).not.toMatch(/\bstyl(e|ed|es|ing)\b|highlight|burn/i);
    expect(doc).not.toMatch(CLAIMS.burnIn.words);
  });

  it('storeClaims finds no conflict with the production build', () => {
    const found = conflicts(eas.build.production.env ?? {}, { doc });
    expect(found).toEqual([]);
  });
});
