import {
  checklistView,
  completeMilestone,
  firstRunKey,
  INITIAL_FIRST_RUN,
  loadFirstRun,
  newlyReached,
  parseFirstRun,
  reconcileWithLibrary,
  saveFirstRunChanges,
  shouldShowRecordTip,
  shouldShowSetupTip,
  takeTip,
  type FirstRunFlags,
  type FirstRunKv,
} from '../firstRun';

const flags = (patch: Partial<FirstRunFlags> = {}): FirstRunFlags => ({ ...INITIAL_FIRST_RUN, ...patch });

function memoryKv(initial: Record<string, unknown> = {}): FirstRunKv & { data: Map<string, unknown> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: async <T,>(key: string, fallback: T) => (data.has(key) ? (data.get(key) as T) : fallback),
    set: async <T,>(key: string, value: T) => void data.set(key, value),
  };
}

describe('firstRun milestones', () => {
  it('completing a milestone implies the earlier ones', () => {
    expect(completeMilestone(INITIAL_FIRST_RUN, 'firstExport')).toMatchObject({ firstScriptCreated: true, firstTakeRecorded: true, firstExport: true });
    expect(completeMilestone(INITIAL_FIRST_RUN, 'firstScriptCreated')).toMatchObject({ firstScriptCreated: true, firstTakeRecorded: false });
  });

  it('reports newly reached milestones in order', () => {
    const next = completeMilestone(flags({ firstScriptCreated: true }), 'firstExport');
    expect(newlyReached(flags({ firstScriptCreated: true }), next)).toEqual(['firstTakeRecorded', 'firstExport']);
    expect(newlyReached(next, next)).toEqual([]);
  });

  it('reconciles with an existing library without touching dismissals', () => {
    expect(reconcileWithLibrary(INITIAL_FIRST_RUN, { scripts: 0, takes: 0 })).toBe(INITIAL_FIRST_RUN);
    expect(reconcileWithLibrary(INITIAL_FIRST_RUN, { scripts: 2, takes: 0 })).toEqual(flags({ firstScriptCreated: true }));
    expect(reconcileWithLibrary(flags({ checklistHidden: true }), { scripts: 1, takes: 1 })).toEqual(
      flags({ firstScriptCreated: true, firstTakeRecorded: true, checklistHidden: true }),
    );
  });

  it('parses persisted values tolerantly and keeps the chain consistent', () => {
    expect(parseFirstRun({})).toEqual(INITIAL_FIRST_RUN);
    expect(parseFirstRun({ firstScriptCreated: 'yes', checklistHidden: 1 })).toEqual(INITIAL_FIRST_RUN);
    expect(parseFirstRun({ firstExport: true })).toMatchObject({ firstScriptCreated: true, firstTakeRecorded: true, firstExport: true });
  });
});

describe('firstRun persistence', () => {
  it('stores one boolean per firstRun.* key and loads it back', async () => {
    const kv = memoryKv();
    const next = completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded');
    await saveFirstRunChanges(kv, INITIAL_FIRST_RUN, next);
    expect([...kv.data.keys()].sort()).toEqual(['firstRun.firstScriptCreated', 'firstRun.firstTakeRecorded']);
    expect(kv.data.get(firstRunKey('firstTakeRecorded'))).toBe(true);
    expect(await loadFirstRun(kv)).toEqual(next);
  });

  it('loads defaults from an empty or foreign store', async () => {
    expect(await loadFirstRun(memoryKv({ 'settings.v1': { x: 1 } }))).toEqual(INITIAL_FIRST_RUN);
  });
});

describe('firstRun view decisions', () => {
  it('walks the checklist write → record → export, then disappears after the first export', () => {
    expect(checklistView(INITIAL_FIRST_RUN, false)).toEqual({ current: 'write', done: { write: false, record: false, export: false }, celebrate: false });
    expect(checklistView(flags({ firstScriptCreated: true }), false)).toMatchObject({ current: 'record', celebrate: false });
    expect(checklistView(completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded'), true)).toMatchObject({ current: 'export', celebrate: true });
    expect(checklistView(completeMilestone(INITIAL_FIRST_RUN, 'firstExport'), true)).toBeNull();
  });

  it('goes back to Record without celebrating once the only take was deleted (the milestone stays set)', () => {
    const tookOne = completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded');
    expect(checklistView(tookOne, false)).toEqual({ current: 'record', done: { write: true, record: false, export: false }, celebrate: false });
    expect(checklistView(tookOne, true)).toEqual({ current: 'export', done: { write: true, record: true, export: false }, celebrate: true });
  });

  it('never shows the checklist after Hide', () => {
    expect(checklistView(flags({ checklistHidden: true }), false)).toBeNull();
    expect(checklistView(flags({ checklistHidden: true, firstScriptCreated: true, firstTakeRecorded: true }), true)).toBeNull();
  });

  it('shows the setup tip once, and only before the first take', () => {
    expect(shouldShowSetupTip(INITIAL_FIRST_RUN)).toBe(true);
    expect(shouldShowSetupTip(flags({ setupTipSeen: true }))).toBe(false);
    expect(shouldShowSetupTip(completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded'))).toBe(false);
  });

  it('shows the record tip until the first take', () => {
    expect(shouldShowRecordTip(INITIAL_FIRST_RUN)).toBe(true);
    expect(shouldShowRecordTip(completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded'))).toBe(false);
  });

  it('points the take tip at captions, then Export, and stops after export or dismissal', () => {
    const took = completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded');
    expect(takeTip(INITIAL_FIRST_RUN, false)).toBeNull();
    expect(takeTip(took, false)).toBe('captions');
    expect(takeTip(took, true)).toBe('export');
    expect(takeTip({ ...took, takeTipDismissed: true }, false)).toBeNull();
    expect(takeTip(completeMilestone(took, 'firstExport'), true)).toBeNull();
  });
});

describe('shouldShowUpgradeMoment', () => {
  const { shouldShowUpgradeMoment, INITIAL_FIRST_RUN: base } = require('../firstRun');
  it('shows once, on the first export, to free users only', () => {
    expect(shouldShowUpgradeMoment(base, false)).toBe(true);
    expect(shouldShowUpgradeMoment(base, true)).toBe(false);
    expect(shouldShowUpgradeMoment({ ...base, firstExport: true }, false)).toBe(false);
    expect(shouldShowUpgradeMoment({ ...base, upgradeMomentSeen: true }, false)).toBe(false);
  });
});

// A first export that finished after the Export sheet closed: its note waits for a later export.
describe('shouldShowPendingUpgradeMoment', () => {
  const { shouldShowPendingUpgradeMoment } = require('../firstRun');
  const exported = completeMilestone(INITIAL_FIRST_RUN, 'firstExport');
  it('shows a skipped note after the first export, to free users only', () => {
    expect(shouldShowPendingUpgradeMoment({ ...exported, upgradeMomentPending: true }, false)).toBe(true);
    expect(shouldShowPendingUpgradeMoment({ ...exported, upgradeMomentPending: true }, true)).toBe(false);
  });
  it('never shows a note that was not skipped, or one already seen', () => {
    expect(shouldShowPendingUpgradeMoment(exported, false)).toBe(false);
    expect(shouldShowPendingUpgradeMoment(INITIAL_FIRST_RUN, false)).toBe(false);
    expect(shouldShowPendingUpgradeMoment({ ...exported, upgradeMomentPending: true, upgradeMomentSeen: true }, false)).toBe(false);
  });
  it('is stored under its own firstRun.* key, and an emptied store forgets it', async () => {
    const kv = memoryKv();
    const pending = { ...exported, upgradeMomentPending: true };
    await saveFirstRunChanges(kv, INITIAL_FIRST_RUN, pending);
    expect(kv.data.get('firstRun.upgradeMomentPending')).toBe(true);
    expect(await loadFirstRun(kv)).toEqual(pending);
    // Delete all empties the firstRun.* keys.
    kv.data.clear();
    expect((await loadFirstRun(kv)).upgradeMomentPending).toBe(false);
  });
  it('is cleared by the store reset and by hydrating the initial flags (Delete all)', () => {
    const { useFirstRun } = require('../../../state/firstRun');
    useFirstRun.getState().hydrate({ ...exported, upgradeMomentPending: true });
    useFirstRun.getState().reset();
    expect(useFirstRun.getState().flags.upgradeMomentPending).toBe(false);
    useFirstRun.getState().hydrate({ ...exported, upgradeMomentPending: true });
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    expect(useFirstRun.getState().flags.upgradeMomentPending).toBe(false);
  });
});

// Launch build review 2026-12-13: the production build has no burn-in, and some phones no captions.
describe('takeTip on what the device and build support', () => {
  const took = completeMilestone(INITIAL_FIRST_RUN, 'firstTakeRecorded');
  it('promises captions in the video only when burn-in works', () => {
    expect(takeTip(took, false, { captions: true, burnIn: true })).toBe('captions');
    expect(takeTip(took, false, { captions: true, burnIn: false })).toBe('captionsSrt');
  });
  it('skips the captions step where captions are unsupported', () => {
    expect(takeTip(took, false, { captions: false, burnIn: false })).toBe('export');
    expect(takeTip(took, false, { captions: false, burnIn: true })).toBe('export');
    expect(takeTip({ ...took, takeTipDismissed: true }, false, { captions: false, burnIn: false })).toBeNull();
  });
});

describe('upgradeMomentBody', () => {
  const { upgradeMomentBody } = require('../firstRun');
  // F7: Pro is unlimited Voice Follow only; caption styles are free, with or without burn-in.
  it('names unlimited Voice Follow, the only Pro benefit, where it works', () => {
    expect(upgradeMomentBody({ voiceFollow: true })).toBe('export.upgradeBodyNoStyles');
  });
  it('has nothing to say when Voice Follow does not work here', () => {
    expect(upgradeMomentBody({ voiceFollow: false })).toBeNull();
  });
});
