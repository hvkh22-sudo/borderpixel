/*
 * B27: the iOS privacy manifest in app.json (expo.ios.privacyManifests, written by prebuild into
 * PrivacyInfo.xcprivacy) must match the drafted App Privacy answers in docs/launch/app-privacy-ios.md:
 * the §3.3 JSON block, the "Collected? Yes" rows of the §2 table, and the required-reason codes of §3.1.
 * Apple expects the App Privacy label and NSPrivacyCollectedDataTypes to agree (Note L).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const DOC = fs.readFileSync(path.join(ROOT, 'docs/launch/app-privacy-ios.md'), 'utf8');
const APP = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo;

/** The text of a "## <n>." or "### <n>" section, up to the next heading of the same or a higher level. */
function section(doc, heading) {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l.startsWith(heading));
  if (start < 0) throw new Error(`no section "${heading}"`);
  const level = /^#+/.exec(heading)[0].length;
  const end = lines.findIndex((l, i) => i > start && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

/** The §3.3 `"privacyManifests": { ... }` code block as an object. */
function docManifest(doc) {
  const block = /```json\n([\s\S]*?)\n```/.exec(section(doc, '### 3.3'));
  if (!block) throw new Error('no JSON block in §3.3');
  return JSON.parse(`{${block[1]}}`).privacyManifests;
}

const cell = (s) => s.replace(/\*\*/g, '').trim();
const words = (s) => s.split(/\s+/).map((w) => (/^[A-Z]{2,}$/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join('');

/**
 * The §2 table rows answered "Collected? Yes", as manifest entries: "Purchases → Purchase History"
 * becomes NSPrivacyCollectedDataTypePurchaseHistory, "**Yes** (conservative)" becomes true, and
 * "App Functionality, Analytics" becomes the two NSPrivacyCollectedDataTypePurpose… values.
 */
function collectedRows(doc) {
  const rows = section(doc, '## 2.')
    .split('\n')
    .filter((l) => l.startsWith('| '))
    .map((l) => l.split('|').slice(1, -1).map(cell));
  return rows
    .filter((r) => r[0].includes('→') && /^Yes\b/.test(r[1]))
    .map((r) => ({
      NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${words(r[0].split('→')[1].trim())}`,
      NSPrivacyCollectedDataTypeLinked: /^Yes\b/.test(r[2]),
      NSPrivacyCollectedDataTypeTracking: /^Yes\b/.test(r[3]),
      NSPrivacyCollectedDataTypePurposes: r[4].split(',').map((p) => `NSPrivacyCollectedDataTypePurpose${words(p.trim())}`),
    }));
}

/** Row names that are not one Apple data type: "Coarse / Precise Location", "Diagnostics (Crash, Performance)". */
const ROW_ALIASES = { Coarse: ['CoarseLocation'], Diagnostics: ['CrashData', 'PerformanceData', 'OtherDiagnosticData'] };

/** Rows answered "No": data types the label must not declare (category rows give their category name). */
function notCollectedRows(doc) {
  return section(doc, '## 2.')
    .split('\n')
    .filter((l) => l.startsWith('| '))
    .map((l) => l.split('|').slice(1, -1).map(cell))
    .filter((r) => /^No\b/.test(r[1]))
    .flatMap((r) => r[0].replace(/\(.*?\)/g, '').split(/,|\//))
    .flatMap((n) => ROW_ALIASES[n.trim()] ?? [words(n.trim())])
    .map((n) => `NSPrivacyCollectedDataType${n}`);
}

/** Category → reason codes named in the §3.1 tables ("FileTimestamp C617.1, 3B52.1; UserDefaults CA92.1"). */
function documentedReasons(doc) {
  const out = {};
  for (const m of section(doc, '### 3.1').matchAll(/(FileTimestamp|UserDefaults|SystemBootTime|DiskSpace)\s+((?:[0-9A-F]{4}\.\d(?:,\s*)?)+)/g)) {
    const key = `NSPrivacyAccessedAPICategory${m[1]}`;
    out[key] = [...new Set([...(out[key] ?? []), ...m[2].split(/,\s*/).filter(Boolean)])];
  }
  return out;
}

function manifestReasons(manifest) {
  return Object.fromEntries(manifest.NSPrivacyAccessedAPITypes.map((t) => [t.NSPrivacyAccessedAPIType, t.NSPrivacyAccessedAPITypeReasons]));
}

const sortTypes = (list) => [...list].sort((a, b) => a.NSPrivacyCollectedDataType.localeCompare(b.NSPrivacyCollectedDataType));

describe('iOS privacy manifest versus the App Privacy answers', () => {
  const manifest = APP.ios.privacyManifests;

  it('app.json has a privacy manifest with no tracking', () => {
    expect(manifest).toBeDefined();
    expect(manifest.NSPrivacyTracking).toBe(false);
    expect(manifest.NSPrivacyTrackingDomains).toEqual([]);
  });

  it('app.json matches the §3.3 block of the doc exactly', () => {
    expect(manifest).toEqual(docManifest(DOC));
  });

  it('declares exactly the data types the §2 table answers "Collected? Yes", with the same linkage, tracking and purposes', () => {
    const rows = collectedRows(DOC);
    expect(rows.length).toBeGreaterThan(0);
    expect(sortTypes(manifest.NSPrivacyCollectedDataTypes)).toEqual(sortTypes(rows));
  });

  it('declares none of the data types the §2 table answers "No"', () => {
    const declared = manifest.NSPrivacyCollectedDataTypes.map((t) => t.NSPrivacyCollectedDataType);
    const no = notCollectedRows(DOC);
    expect(no).toEqual(
      expect.arrayContaining(['NSPrivacyCollectedDataTypeAudioData', 'NSPrivacyCollectedDataTypeDeviceID', 'NSPrivacyCollectedDataTypeCoarseLocation', 'NSPrivacyCollectedDataTypeCrashData']),
    );
    expect(declared.filter((d) => no.includes(d))).toEqual([]);
  });

  it('gives every required-reason code that §3.1 found in the dependency tree', () => {
    const have = manifestReasons(manifest);
    const need = documentedReasons(DOC);
    expect(Object.keys(need).sort()).toEqual(Object.keys(have).sort());
    for (const [category, codes] of Object.entries(need)) expect([category, have[category]]).toEqual([category, expect.arrayContaining(codes)]);
  });

  it('no local config plugin writes its own privacy manifest (app.json stays the single source)', () => {
    const local = APP.plugins.map((p) => (Array.isArray(p) ? p[0] : p)).filter((p) => p.startsWith('./'));
    for (const p of local) {
      const file = [`${p}.js`, `${p}.ts`, `${p}/index.js`].map((f) => path.join(ROOT, f)).find((f) => fs.existsSync(f));
      expect([p, Boolean(file)]).toEqual([p, true]);
      expect([p, /PrivacyInfo|NSPrivacy|privacyManifests/.test(fs.readFileSync(file, 'utf8'))]).toEqual([p, false]);
    }
  });
});

describe('the comparison catches a mismatch', () => {
  const manifest = APP.ios.privacyManifests;
  it('flags a data type that the label does not declare, and a flipped linkage', () => {
    const rows = collectedRows(DOC);
    const extra = [...manifest.NSPrivacyCollectedDataTypes, { ...manifest.NSPrivacyCollectedDataTypes[0], NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeCrashData' }];
    expect(sortTypes(extra)).not.toEqual(sortTypes(rows));
    const flipped = manifest.NSPrivacyCollectedDataTypes.map((t, i) => (i === 0 ? { ...t, NSPrivacyCollectedDataTypeLinked: !t.NSPrivacyCollectedDataTypeLinked } : t));
    expect(sortTypes(flipped)).not.toEqual(sortTypes(rows));
  });
  it('reads a "Collected? Yes" row from a table', () => {
    const doc = '## 2. Answers\n\n| Type | Collected? | Linked? | Tracking? | Purposes | Notes |\n|---|---|---|---|---|---|\n| **Diagnostics → Crash Data** | Yes | **No** | No | App Functionality, Analytics | x |\n| Audio Data | **No** | — | — | — | — |\n';
    expect(collectedRows(doc)).toEqual([
      {
        NSPrivacyCollectedDataType: 'NSPrivacyCollectedDataTypeCrashData',
        NSPrivacyCollectedDataTypeLinked: false,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: ['NSPrivacyCollectedDataTypePurposeAppFunctionality', 'NSPrivacyCollectedDataTypePurposeAnalytics'],
      },
    ]);
    expect(notCollectedRows(doc)).toEqual(['NSPrivacyCollectedDataTypeAudioData']);
  });
});
