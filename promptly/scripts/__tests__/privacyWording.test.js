/**
 * B9: the founder approved "stored on your phone" (with the backups disclosure in Settings ›
 * Privacy). The old "stays on your device" claim is inaccurate now that phone backups are on, so it
 * must not come back in the store texts, screenshot copy, iOS permission strings, the in-app
 * dictionaries, the support site or the App Review notes, in any of the 7 languages.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/** The old claim, per language. */
const OLD_CLAIM = [
  /stay(s|ing)? on (your|the|this) (device|phone|iphone)/i, // en
  /נשאר(ים|ות|ת)? (ב|על ה)(מכשיר|טלפון)/, // he
  /se quedan en (tu|el) (dispositivo|teléfono)/i, // es
  /ficam no (seu )?(dispositivo|aparelho|celular)/i, // pt
  /restent sur (votre |l’|l')(appareil|téléphone)/i, // fr
  /bleiben auf (deinem|dem) (Gerät|Handy)/i, // de
  /تبقى\s+\S+\s+على\s+(هذا\s+)?(الجهاز|الهاتف)|تبقى\s+على\s+(هذا\s+)?(الجهاز|الهاتف)/, // ar
];

function files(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p, ext));
    else if (ext.some((x) => p.endsWith(x))) out.push(p);
  }
  return out;
}

const TARGETS = [
  ...files(path.join(ROOT, 'store'), ['.txt']),
  ...files(path.join(ROOT, 'scripts', 'store-screenshots'), ['.json']),
  ...files(path.join(ROOT, 'locales'), ['.json']),
  ...files(path.join(ROOT, 'src', 'localization'), ['.ts']).filter((f) => !f.includes('__tests__')),
  ...files(path.join(ROOT, '..', 'apps', 'promptly'), ['.html']),
  path.join(ROOT, 'app.json'),
  path.join(ROOT, 'docs', 'launch', 'app-review-notes.md'),
].map((f) => path.relative(ROOT, f));

describe('approved privacy wording', () => {
  it('covers every language dictionary and permission-string file', () => {
    for (const l of ['en', 'he', 'es', 'pt', 'fr', 'de', 'ar']) {
      expect(TARGETS).toContain(path.join('locales', `${l}.json`));
      expect(TARGETS).toContain(path.join('src', 'localization', `${l}.ts`));
    }
  });

  it.each(TARGETS)('%s no longer says recordings "stay on your device"', (rel) => {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const re of OLD_CLAIM) expect(text).not.toMatch(re);
  });

  it('catches the old claim in each language (the patterns work)', () => {
    const samples = [
      'Recordings stay on your device.',
      'ההקלטות נשארות במכשיר.',
      'Las grabaciones se quedan en tu dispositivo.',
      'As gravações ficam no seu aparelho.',
      'Les enregistrements restent sur votre appareil.',
      'Aufnahmen bleiben auf deinem Gerät.',
      'تبقى التسجيلات على الجهاز.',
    ];
    samples.forEach((s, i) => expect(s).toMatch(OLD_CLAIM[i]));
  });
});

// App Review guideline 5.1.1(i): the policy names who gets the data, what protection they owe it,
// how long it is kept and how to have it deleted, with the same 30 days as the support pages.
describe('privacy policy page', () => {
  const page = (p) => fs.readFileSync(path.join(ROOT, '..', 'apps', 'promptly', p, 'index.html'), 'utf8');

  it('covers recipients, protection, retention and deletion', () => {
    const text = page('privacy');
    for (const name of ['RevenueCat', 'Apple', 'Google']) expect(text).toContain(name);
    expect(text).toMatch(/must protect it at least as well as this policy/);
    expect(text).toMatch(/purchase record for that ID until you ask us to delete it/);
    expect(text).toMatch(/keep it until you ask us to delete it/);
    expect(text).toMatch(/within 30 days/);
    expect(page('support')).toMatch(/Within 30 days/);
    expect(page('he/support')).toContain('תוך 30 יום');
  });
});
