/**
 * Builds the open-source notices shown in Settings › Open-source licenses.
 *
 *   npx expo export --platform ios --source-maps --output-dir /tmp/exp
 *   node scripts/licenses.js /tmp/exp/_expo/static/js/ios/<entry>.hbc.map
 *
 * Packages = those whose code is in the JS bundle (from the source map) plus every direct dependency
 * (native code is linked from them). Each entry keeps the package's own license file text, so the
 * copyright lines travel with the app as MIT/BSD/Apache ask. Native libraries pulled in by CocoaPods
 * or Gradle (for example the RevenueCat native SDKs) are not listed here; see the docs note.
 * Output: src/generated/licenses.json (committed). A unit test fails when a dependency is added or
 * its version changes without re-running this script.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src', 'generated', 'licenses.json');
const LICENSE_FILE = /^(licen[sc]e|copying|notice)(\.(md|txt|markdown))?$/i;

/**
 * Packages from source-map paths, as name → directory relative to the project. Paths look like
 * "/node_modules/expo/node_modules/@expo/cli/build/x.js": the innermost node_modules segment names
 * the package, and the prefix keeps nested copies apart from the top-level one.
 */
function bundlePackages(sources) {
  const out = new Map();
  for (const s of sources) {
    const i = s.lastIndexOf('node_modules/');
    if (i < 0) continue;
    const parts = s.slice(i + 'node_modules/'.length).split('/');
    const name = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];
    const dir = `${s.slice(0, i).replace(/^\/+/, '')}node_modules/${name}`;
    if (!out.has(name) || dir.length < out.get(name).length) out.set(name, dir);
  }
  return out;
}

function licenseId(pkg) {
  const l = pkg.license ?? (Array.isArray(pkg.licenses) ? pkg.licenses.map((x) => x.type ?? x).join(' OR ') : undefined);
  return typeof l === 'string' ? l : (l?.type ?? 'UNKNOWN');
}

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN
AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE
OR OTHER DEALINGS IN THE SOFTWARE.`;

/** Holder for packages published without a license file: React Native's and Metro's own packages. */
function knownHolder(name) {
  return name.startsWith('@react-native/') || name.startsWith('metro') ? 'Meta Platforms, Inc. and affiliates.' : null;
}

/** "Name <mail> (url)" → "Name" (no e-mail addresses in the app). */
function authorName(author) {
  const raw = typeof author === 'string' ? author : author?.name;
  return raw ? raw.replace(/<[^>]*>|\([^)]*\)/g, '').trim() || null : null;
}

/** Standard MIT text with the package's copyright holder, for MIT packages shipped without a file. */
function fallbackText(name, pkg, license) {
  if (license !== 'MIT') return '';
  const holder = knownHolder(name) ?? authorName(pkg.author);
  return holder ? `MIT License\n\nCopyright (c) ${holder}\n\n${MIT_TEXT}` : '';
}

function readPackage(name, relDir) {
  const dir = path.join(ROOT, relDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const files = fs.readdirSync(dir).filter((f) => LICENSE_FILE.test(f)).sort();
  const text = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim()).join('\n\n');
  const license = licenseId(pkg);
  return { name, version: pkg.version, license, text: text || fallbackText(name, pkg, license) };
}

/** names: Map of package name → directory relative to the project. */
function build(names) {
  const texts = {};
  const packages = [...names.keys()].sort().map((n) => {
    const p = readPackage(n, names.get(n));
    let textId = null;
    if (p.text) {
      textId = crypto.createHash('sha256').update(p.text).digest('hex').slice(0, 12);
      texts[textId] = p.text;
    }
    return { name: p.name, version: p.version, license: p.license, textId };
  });
  return { packages, texts };
}

module.exports = { bundlePackages, licenseId, authorName, fallbackText, build };

if (require.main === module) {
  const mapPath = process.argv[2];
  if (!mapPath) {
    console.error('usage: node scripts/licenses.js <bundle source map>');
    process.exit(2);
  }
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  const names = bundlePackages(map.sources);
  for (const d of Object.keys(require(path.join(ROOT, 'package.json')).dependencies)) if (!names.has(d)) names.set(d, `node_modules/${d}`);
  const data = build(names);
  fs.writeFileSync(OUT, `${JSON.stringify(data, null, 1)}\n`);
  const missing = data.packages.filter((p) => !p.textId).map((p) => p.name);
  console.log(`${data.packages.length} packages, ${Object.keys(data.texts).length} distinct license texts, ${fs.statSync(OUT).size} bytes`);
  if (missing.length) console.log(`no license file (license id only): ${missing.join(', ')}`);
}
