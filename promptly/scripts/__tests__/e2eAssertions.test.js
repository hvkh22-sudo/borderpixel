/**
 * Three gated Maestro checks must fail when the feature they gate is broken (they only run in CI).
 *
 * - Flow 17 (pause mark): an unscoped text check for "//" also matched the editor-pause button's
 *   own accessibility label ("Insert a pause mark (//)"), so it passed with no mark in the script. The
 *   check is scoped to the editor body.
 * - B51 media-permission-save: waiting for export-status and then for export-save-photos (always on
 *   screen) passed on "Export failed…" too. The status must read the en "saved" string.
 * - Flow 19 (safe zone, gates safe-zone-he/en): the switch was tapped blind. Its setting is persisted,
 *   so a run that starts with the guide on turned it off and still passed. The flow turns it on only
 *   when it is off, then asserts the switch is checked.
 * - Flows 12 and 16 (the hidden gesture): five taps are exactly enough, and iOS uses the first tap on a list
 *   that still moves to stop it. The list settles before the taps.
 *
 * Maestro matches `text` as a whole-string regex (Java syntax) against an element's text, hint or
 * accessibility text; `(?s)` lets `.` cross the line breaks of a multi-line TextInput value.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { en } = require('../../src/localization/en');
const { DIAGNOSTICS_TAPS, DIAGNOSTICS_TAP_WINDOW_MS } = require('../../src/features/diagnostics/tapUnlock');
const { templateById } = require('../../src/features/scripts/templates');

const root = path.join(__dirname, '..', '..');
const steps = (file) => {
  const docs = yaml.loadAll(fs.readFileSync(path.join(root, '.maestro', file), 'utf8'));
  return docs[docs.length - 1] || [];
};
const header = (file) =>
  fs
    .readFileSync(path.join(root, '.maestro', file), 'utf8')
    .split('\n')
    .filter((l) => l.startsWith('#'))
    .join('\n');

/** Whole-string match like Maestro (Java `matches`), with a leading `(?s)` as the JS `s` flag. */
const maestroMatches = (pattern, value) => {
  const dotAll = pattern.startsWith('(?s)');
  const re = new RegExp(`^(?:${dotAll ? pattern.slice(4) : pattern})$`, dotAll ? 's' : '');
  return re.test(value);
};

/** True when a Maestro command is marked `optional: true` (a gate must not be). */
const isOptional = (cmd) => Boolean(cmd && cmd.optional);

describe('flows 12 and 16: the five taps that open Diagnostics', () => {
  it.each(['12-licenses-diagnostics.yaml', '16-media-selftest.yaml'])('%s lets the list settle right before them', (file) => {
    const list = steps(file);
    const taps = list.findIndex((s) => s.tapOn && s.tapOn.id === 'settings-version');
    expect(list[taps].tapOn.repeat).toBe(DIAGNOSTICS_TAPS);
    expect(list[taps].tapOn.delay).toBeLessThan(DIAGNOSTICS_TAP_WINDOW_MS);
    expect(list[taps - 1].waitForAnimationToEnd.timeout).toBeGreaterThan(0);
    expect(list[taps - 2].scrollUntilVisible.element.id).toBe('settings-version');
  });
});

describe('flow 17: the pause-mark check looks at the script body', () => {
  const list = steps('17-templates-marks.yaml');
  const pause = list.findIndex((s) => s.tapOn && s.tapOn.id === 'editor-pause');
  const check = list.slice(pause + 1).find((s) => s.assertVisible);

  it('asserts on editor-body right after tapping editor-pause, not on any element', () => {
    expect(pause).toBeGreaterThan(0);
    expect(check).toBeDefined();
    expect(check.assertVisible.id).toBe('editor-body');
    expect(isOptional(check.assertVisible)).toBe(false);
  });

  it('matches the multi-line template body only once it holds a pause mark', () => {
    const body = templateById('en', 'quickTip').body;
    expect(body).toContain('\n');
    expect(body).not.toContain('//');
    const pattern = check.assertVisible.text;
    expect(maestroMatches(pattern, body)).toBe(false);
    expect(maestroMatches(pattern, `${body} // `)).toBe(true);
    // A mark inserted mid-body still has line breaks on both sides of it.
    const [first, ...rest] = body.split('\n');
    expect(maestroMatches(pattern, `${first} // \n${rest.join('\n')}`)).toBe(true);
  });
});

describe('B51 media-permission-save: the save must succeed, not just show a status', () => {
  const list = steps('extra/media-permission-save.yaml');
  const wait = list.findIndex((s) => s.extendedWaitUntil && s.extendedWaitUntil.visible && s.extendedWaitUntil.visible.id === 'export-status');

  it('asserts export-status reads the en "saved" message after it appears', () => {
    expect(wait).toBeGreaterThan(0);
    const check = list.slice(wait + 1).find((s) => s.assertVisible && s.assertVisible.id === 'export-status');
    expect(check).toBeDefined();
    expect(check.assertVisible.text).toBe(en.export.savedAndroid);
    expect(isOptional(check.assertVisible)).toBe(false);
    // The failure messages must not satisfy it.
    for (const other of [en.export.photosPermission, en.export.photosPermissionAndroid]) expect(maestroMatches(check.assertVisible.text, other)).toBe(false);
  });

  it('says in its header that the save must succeed', () => {
    expect(header('extra/media-permission-save.yaml')).toMatch(/Saved to your Gallery/);
    expect(header('extra/media-permission-save.yaml')).not.toMatch(/\(saved, or the permission message\)/);
  });

  it('runs in English: the extra-checks script never switches the system language', () => {
    const script = fs.readFileSync(path.join(root, '..', '.github', 'scripts', 'android-e2e-extra.sh'), 'utf8');
    expect(script).not.toMatch(/persist\.sys\.locale|set_locale/);
  });
});

describe('flow 05: the saved message is checked per platform', () => {
  const list = steps('05-export.yaml');
  const en = require('../../src/localization/en').en;

  it.each([
    ['iOS', en.export.saved],
    ['Android', en.export.savedAndroid],
  ])('asserts the %s wording, not optional', (platform, text) => {
    const checks = list
      .filter((s) => s.runFlow && s.runFlow.when && s.runFlow.when.platform === platform)
      .flatMap((s) => s.runFlow.commands || [])
      .filter((c) => c.assertVisible && c.assertVisible.id === 'export-status');
    expect(checks).toHaveLength(1);
    expect(checks[0].assertVisible.text).toBe(text);
    expect(isOptional(checks[0].assertVisible)).toBe(false);
  });
});

describe('flow 19: the safe-zone guide is on before the camera opens', () => {
  const list = steps('19-safe-zone.yaml');
  const scroll = list.findIndex((s) => s.scrollUntilVisible && s.scrollUntilVisible.element.id === 'prepare-safe-zone');
  const start = list.findIndex((s) => s.tapOn && s.tapOn.id === 'prepare-start');
  const between = list.slice(scroll + 1, start);

  it('never taps the switch blind (the setting persists between runs)', () => {
    expect(scroll).toBeGreaterThan(0);
    expect(between.some((s) => s.tapOn && s.tapOn.id === 'prepare-safe-zone')).toBe(false);
    const toggle = between.find((s) => s.runFlow && s.runFlow.commands && s.runFlow.commands.some((c) => c.tapOn && c.tapOn.id === 'prepare-safe-zone'));
    expect(toggle).toBeDefined();
    expect(toggle.runFlow.when.notVisible).toEqual({ id: 'prepare-safe-zone', checked: true });
  });

  it('asserts the switch is checked before leaving Setup', () => {
    const check = between.find((s) => s.assertVisible && s.assertVisible.id === 'prepare-safe-zone');
    expect(check).toBeDefined();
    expect(check.assertVisible.checked).toBe(true);
    expect(isOptional(check.assertVisible)).toBe(false);
  });

  it('puts the testID on the Switch itself, so `checked` reads the switch state', () => {
    const src = fs.readFileSync(path.join(root, 'src', 'components', 'ListRow.tsx'), 'utf8');
    expect(src).toMatch(/<Switch\s+testID=\{testID\}/);
  });

  it('says in the flow header and in hebrew-android.sh what the gate checks', () => {
    expect(header('19-safe-zone.yaml')).toMatch(/switch checked \(prepare-safe-zone\)/);
    const script = fs.readFileSync(path.join(root, '..', '.github', 'scripts', 'hebrew-android.sh'), 'utf8');
    expect(script).toMatch(/Safe-zone side \(flow 19\)[^]*switch checked \(prepare-safe-zone\)[^]*19-safe-zone\.yaml/);
  });
});
