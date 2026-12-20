/**
 * Every element id a Maestro flow looks for must still exist in the app source.
 *
 * A renamed or removed testID otherwise shows up only as a timeout in an emulator or simulator run,
 * which takes about an hour to reach. This check fails in the js job instead. It is a static check:
 * an id passes when it appears as a string literal in non-test app source, or when it matches a
 * template testID such as `preset-${p.id}`. It cannot tell whether the element is on screen at
 * the right moment; the e2e runs still do that.
 *
 * Skipped: ids with `${...}` (filled in from a flow's env or a script), Android system ids
 * (`android:id/...`, `com.android...:id/...`) and the ids listed in INTENTIONALLY_ABSENT.
 * An id written as a regex made only of `(a|b)` and `(x)?` groups passes when every plain id it
 * stands for exists (flows use these for "either screen" waits, and each side must still exist).
 * Any other pattern passes when at least one known id or template sample matches it.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..', '..');
const maestroDir = path.join(root, '.maestro');
const srcDir = path.join(root, 'src');

/** Ids that flows wait on precisely because they never appear (optional pauses). */
const INTENTIONALLY_ABSENT = new Set(['maestro-wait-never-present']);

function walk(dir, keep) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '__tests__') continue;
      out.push(...walk(full, keep));
    } else if (keep(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Every string value under an `id` key, at any depth, with the file it came from. */
function maestroIds() {
  const found = [];
  const visit = (node, file) => {
    if (Array.isArray(node)) node.forEach((n) => visit(n, file));
    else if (node && typeof node === 'object') {
      for (const [key, value] of Object.entries(node)) {
        if (key === 'id' && typeof value === 'string') found.push({ id: value, file });
        else visit(value, file);
      }
    }
  };
  for (const file of walk(maestroDir, (n) => /\.ya?ml$/.test(n))) {
    for (const doc of yaml.loadAll(fs.readFileSync(file, 'utf8'))) visit(doc, path.relative(root, file));
  }
  return found;
}

function appSource() {
  const files = walk(srcDir, (n) => /\.(ts|tsx)$/.test(n) && !/\.test\.(ts|tsx)$/.test(n));
  const literals = new Set();
  const templates = [];
  for (const file of files) {
    const code = fs.readFileSync(file, 'utf8');
    for (const m of code.matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"/g)) literals.add(m[1] ?? m[2]);
    for (const m of code.matchAll(/`([^`]*)`/g)) {
      const body = m[1];
      if (!body.includes('${')) {
        literals.add(body);
        continue;
      }
      const parts = body.split(/\$\{[^}]*\}/);
      // A template with no fixed prefix (`${a}-${b}`) would match almost anything.
      if (parts[0].length < 3) continue;
      const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      templates.push({
        source: body,
        regex: new RegExp(`^${parts.map(escape).join('.+')}$`),
        sample: parts.join('x'),
      });
    }
  }
  return { literals, templates };
}

const { literals, templates } = appSource();
const known = (id) => literals.has(id) || templates.some((t) => t.regex.test(id));
const isPlain = (id) => /^[\w.-]+$/.test(id);

/** Expands `(a|b)` and `(x)?` groups into every plain id they stand for; null if anything else is left. */
function expand(id) {
  let out = [id];
  for (let round = 0; round < 8 && out.some((s) => s.includes('(')); round++) {
    out = out.flatMap((s) => {
      const m = s.match(/\(([\w|-]*)\)(\?)?/);
      if (!m) return [s];
      const alts = m[1].split('|');
      if (m[2]) alts.push('');
      return alts.map((a) => s.slice(0, m.index) + a + s.slice(m.index + m[0].length));
    });
    if (out.length > 64) return null;
  }
  return out.every(isPlain) ? out : null;
}

function check(id) {
  if (INTENTIONALLY_ABSENT.has(id) || id.includes('${') || id.includes(':id/')) return true;
  if (isPlain(id)) return known(id);
  const plain = expand(id);
  if (plain) return plain.every(known);
  let re;
  try {
    re = new RegExp(`^(?:${id})$`);
  } catch {
    return false;
  }
  return [...literals].some((l) => re.test(l)) || templates.some((t) => re.test(t.sample));
}

describe('Maestro element ids exist in the app source', () => {
  const ids = maestroIds();

  it('finds the flows and their ids', () => {
    expect(ids.length).toBeGreaterThan(100);
  });

  it('every id a flow looks for is still in the source', () => {
    const missing = ids.filter(({ id }) => !check(id)).map(({ id, file }) => `${file}: ${id}`);
    expect([...new Set(missing)]).toEqual([]);
  });

  it('catches a renamed id, a missing alternative and a dead regex', () => {
    expect(check('export-share-video')).toBe(true);
    expect(check('export-share-video-renamed')).toBe(false);
    expect(check('(captions-save|captions-error)')).toBe(true);
    expect(check('(captions-save|captions-gone-missing)')).toBe(false);
    expect(check('selftest-(pass|fail)')).toBe(true);
    expect(check('take-(export|vanished)?')).toBe(false);
    expect(check('license-.*')).toBe(true);
    expect(check('no-such-screen-.*')).toBe(false);
  });

  it('resolves template testIDs and skips the ids it cannot check', () => {
    expect(check('preset-youtube')).toBe(true);
    expect(check('settings-speech-en-US')).toBe(true);
    expect(check('${output.tapId}')).toBe(true);
    expect(check('com.android.permissioncontroller:id/permission_allow_button')).toBe(true);
    expect(check('maestro-wait-never-present')).toBe(true);
  });
});
