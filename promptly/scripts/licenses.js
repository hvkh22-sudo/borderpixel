/**
 * Builds the open-source notices shown in Settings › Open-source licenses.
 *
 *   npx expo export --platform ios --source-maps --output-dir /tmp/exp
 *   node scripts/licenses.js /tmp/exp/_expo/static/js/ios/<entry>.hbc.map
 *
 * Packages = those whose code is in the JS bundle (from the source map) plus every direct dependency
 * (native code is linked from them). Each entry keeps the package's own license file text, so the
 * copyright lines travel with the app as MIT/BSD/Apache ask.
 *
 * Native libraries (B26): pods and Gradle artifacts that the native packages declare (RevenueCat's
 * native SDKs, React Native's C++ libraries such as folly, boost, glog and fmt, AndroidX Media3 and
 * CameraX, OkHttp, ...) are not in the JS bundle. `nativeDependencies()` reads them from the podspecs
 * and build.gradle files in node_modules (no prebuild needed), and every one must match an entry in
 * scripts/native-licenses/libraries.json, whose license files are copied verbatim from upstream at the
 * pinned version. Refresh only that part with:
 *
 *   node scripts/licenses.js --native
 *
 * Libraries that Gradle or CocoaPods pull in one level further down (for example the RevenueCat
 * iOS SDK behind PurchasesHybridCommon) are not visible in node_modules; they are listed by hand with
 * "via". Re-check those when RevenueCat or React Native is updated.
 *
 * Output: src/generated/licenses.json (committed). Unit tests fail when a dependency is added or its
 * version changes without re-running this script, or when a native library has no entry.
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

const NATIVE_DIR = path.join(__dirname, 'native-licenses');
/** The curated native library table (see the header). */
const NATIVE_LIBRARIES = JSON.parse(fs.readFileSync(path.join(NATIVE_DIR, 'libraries.json'), 'utf8')).libraries;

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Node's lookup: the nearest node_modules/<name> from `from` upwards, staying inside `root`. */
function resolvePackageDir(root, name, from) {
  for (let d = from; d.startsWith(root); d = path.dirname(d)) {
    const c = path.join(d, 'node_modules', name);
    if (fs.existsSync(path.join(c, 'package.json'))) return c;
    if (d === root) break;
  }
  return null;
}

/** Every installed package reachable from the project's dependencies (not devDependencies), name → dir. */
function reachablePackages(root) {
  const seen = new Map();
  const walk = (dir) => {
    const pkg = readJson(path.join(dir, 'package.json'));
    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      const d = resolvePackageDir(root, name, dir);
      if (!d || [...seen.values()].includes(d)) continue;
      seen.set(seen.has(name) ? `${name}@${d}` : name, d);
      walk(d);
    }
  };
  walk(root);
  return seen;
}

function filesIn(dir, test, skip = () => false) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && !e.name.startsWith('.') && !skip(p)) out.push(...filesIn(p, test, skip));
    } else if (test(e.name)) out.push(p);
  }
  return out;
}

// `s.dependency 'X'`, but not `test_spec.dependency` (test targets do not ship).
const POD_DEP = /^\s*(\w+)\.dependency\s+['"]([^'"/\s]+)/gm;
const GRADLE_DEP = /^\s*(?:api|implementation)\s*\(?\s*['"]([\w.-]+):([\w.-]+)/gm;
const GRADLE_CATALOG_DEP = /^\s*(?:api|implementation)\(libs\.([\w.]+)\)/gm;
const POD_NAME = /^[A-Za-z][\w+.-]*$/;

/** Pods that React Native's codegen generates into the app at `pod install` (no podspec in node_modules). */
const GENERATED_PODS = ['ReactAppDependencyProvider', 'ReactCodegen'];

/** Podspecs of a package: at its root, in ios/ and apple/ (React Native: everywhere outside node_modules). */
function podspecs(dir, deep) {
  if (deep) return filesIn(dir, (n) => n.endsWith('.podspec'), (p) => /[\\/](android|ReactAndroid|template)$/.test(p));
  return [dir, path.join(dir, 'ios'), path.join(dir, 'apple')].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.podspec')).map((f) => path.join(d, f)) : []));
}

function gradleFiles(dir) {
  return ['build.gradle', 'build.gradle.kts'].map((f) => path.join(dir, 'android', f)).filter((f) => fs.existsSync(f));
}

/** React Native's own Android libraries: ReactAndroid's `api(libs.x)` lines resolved via its version catalog. */
function reactAndroidArtifacts(rnDir) {
  const catalog = path.join(rnDir, 'gradle', 'libs.versions.toml');
  if (!fs.existsSync(catalog)) return [];
  const modules = new Map();
  for (const m of fs.readFileSync(catalog, 'utf8').matchAll(/^([\w-]+)\s*=\s*\{([^}]*)\}/gm)) {
    const mod = /module\s*=\s*"([^"]+)"/.exec(m[2]);
    const grp = /group\s*=\s*"([^"]+)"/.exec(m[2]);
    const nm = /name\s*=\s*"([^"]+)"/.exec(m[2]);
    const id = mod ? mod[1] : grp && nm ? `${grp[1]}:${nm[1]}` : null;
    if (id) modules.set(m[1].replace(/-/g, '.'), id);
  }
  const out = [];
  for (const f of ['build.gradle.kts', path.join('hermes-engine', 'build.gradle.kts')]) {
    const file = path.join(rnDir, 'ReactAndroid', f);
    if (!fs.existsSync(file)) continue;
    for (const m of fs.readFileSync(file, 'utf8').matchAll(GRADLE_CATALOG_DEP)) if (modules.has(m[1])) out.push(modules.get(m[1]));
  }
  return out;
}

/**
 * Third-party native libraries the app links: [{ platform: 'ios' | 'android', id, from }]. `id` is a
 * pod name or "group:artifact". Pods that an npm package provides itself (React-Core, ExpoModulesCore,
 * NitroModules, ...) and React Native's own Android artifact are left out: their npm entry covers
 * them. React Native's third-party-podspecs (folly, boost, glog, ...) and Hermes are third-party code
 * that React Native builds in, so they are kept.
 */
function nativeDependencies(root) {
  const pkgDirs = [...reachablePackages(root).entries()];
  const modulesDir = path.join(root, 'modules');
  if (fs.existsSync(modulesDir))
    for (const e of fs.readdirSync(modulesDir, { withFileTypes: true })) if (e.isDirectory()) pkgDirs.push([`modules/${e.name}`, path.join(modulesDir, e.name)]);

  const localPods = new Set(GENERATED_PODS);
  const thirdPartyLocal = new Set(['hermes-engine']);
  const podDeps = [];
  const out = new Map();
  const add = (platform, id, from) => {
    const key = `${platform} ${id}`;
    if (!out.has(key)) out.set(key, { platform, id, from });
  };
  for (const [name, dir] of pkgDirs) {
    const isRN = name === 'react-native';
    for (const spec of podspecs(dir, isRN)) {
      const pod = path.basename(spec, '.podspec');
      localPods.add(pod);
      if (isRN && path.basename(path.dirname(spec)) === 'third-party-podspecs') thirdPartyLocal.add(pod);
      for (const m of fs.readFileSync(spec, 'utf8').matchAll(POD_DEP)) if (!/test/i.test(m[1])) podDeps.push([m[2], name]);
    }
    if (isRN) {
      for (const rb of filesIn(path.join(dir, 'scripts', 'cocoapods'), (n) => n.endsWith('.rb'), (p) => p.endsWith('__tests__')))
        for (const m of fs.readFileSync(rb, 'utf8').matchAll(POD_DEP)) if (!/test/i.test(m[1])) podDeps.push([m[2], name]);
      for (const id of reactAndroidArtifacts(dir)) add('android', id, name);
    }
    for (const g of gradleFiles(dir))
      for (const m of fs.readFileSync(g, 'utf8').matchAll(GRADLE_DEP)) if (m[1] !== 'com.facebook.react') add('android', `${m[1]}:${m[2]}`, name);
  }
  // React Native's aggregate of the third-party pods below (a prebuilt xcframework of the same code).
  thirdPartyLocal.delete('ReactNativeDependencies');
  for (const pod of thirdPartyLocal) if (localPods.has(pod)) add('ios', pod, 'react-native');
  for (const [pod, from] of podDeps) if (POD_NAME.test(pod) && (!localPods.has(pod) || thirdPartyLocal.has(pod))) add('ios', pod, from);
  return [...out.values()].sort((a, b) => `${a.platform} ${a.id}`.localeCompare(`${b.platform} ${b.id}`));
}

function matches(lib, dep) {
  if (dep.platform === 'ios') return (lib.pods ?? []).includes(dep.id);
  // "group:" or "group." is a prefix; anything else names one artifact.
  return (lib.maven ?? []).some((m) => dep.id === m || (/[:.]$/.test(m) && dep.id.startsWith(m)));
}

/** Native dependencies that no library entry covers. */
function unlicensedNative(deps, libraries) {
  return deps.filter((d) => !libraries.some((l) => matches(l, d)));
}

/** Entries that match nothing linked (except those reached through another library, marked "via"). */
function unusedNative(deps, libraries) {
  return libraries.filter((l) => !l.via && !deps.some((d) => matches(l, d)));
}

/** The shown native entries and their texts, in the shape of licenses.json. */
function buildNative(libraries) {
  const texts = {};
  const native = libraries
    .filter((l) => l.show !== false)
    .map((l) => {
      const text = fs.readFileSync(path.join(NATIVE_DIR, 'texts', l.text), 'utf8').replace(/\r\n/g, '\n').trim();
      const textId = crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
      texts[textId] = text;
      return { name: l.name, version: l.version ?? '', license: l.license, platforms: l.platforms, copyright: l.copyright ?? null, textId };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { native, texts };
}

/** Puts the native part into existing notices: keeps the packages, drops texts nothing uses. */
function withNative(data, libraries) {
  const { native, texts } = buildNative(libraries);
  const all = { ...data.texts, ...texts };
  const used = new Set([...data.packages.map((p) => p.textId), ...native.map((n) => n.textId)]);
  return { packages: data.packages, native, texts: Object.fromEntries(Object.entries(all).filter(([id]) => used.has(id))) };
}

module.exports = {
  bundlePackages,
  licenseId,
  authorName,
  fallbackText,
  build,
  nativeDependencies,
  unlicensedNative,
  unusedNative,
  buildNative,
  withNative,
  NATIVE_LIBRARIES,
};

function reportNative() {
  const missing = unlicensedNative(nativeDependencies(ROOT), NATIVE_LIBRARIES);
  for (const d of missing) console.log(`native library without an entry in scripts/native-licenses/libraries.json: ${d.platform} ${d.id} (from ${d.from})`);
  return missing.length;
}

if (require.main === module && process.argv[2] === '--native') {
  const data = withNative(JSON.parse(fs.readFileSync(OUT, 'utf8')), NATIVE_LIBRARIES);
  fs.writeFileSync(OUT, `${JSON.stringify(data, null, 1)}\n`);
  console.log(`${data.native.length} native libraries, ${fs.statSync(OUT).size} bytes`);
  process.exit(reportNative() ? 1 : 0);
} else if (require.main === module) {
  const mapPath = process.argv[2];
  if (!mapPath) {
    console.error('usage: node scripts/licenses.js <bundle source map> | --native');
    process.exit(2);
  }
  const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
  const names = bundlePackages(map.sources);
  for (const d of Object.keys(require(path.join(ROOT, 'package.json')).dependencies)) if (!names.has(d)) names.set(d, `node_modules/${d}`);
  const data = withNative(build(names), NATIVE_LIBRARIES);
  fs.writeFileSync(OUT, `${JSON.stringify(data, null, 1)}\n`);
  const missing = data.packages.filter((p) => !p.textId).map((p) => p.name);
  console.log(`${data.packages.length} packages, ${Object.keys(data.texts).length} distinct license texts, ${fs.statSync(OUT).size} bytes`);
  if (missing.length) console.log(`no license file (license id only): ${missing.join(', ')}`);
  process.exit(reportNative() ? 1 : 0);
}
