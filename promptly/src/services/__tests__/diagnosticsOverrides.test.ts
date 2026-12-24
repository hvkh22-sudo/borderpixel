/**
 * @jest-environment node
 */
import { migrate } from '../../storage/migrations';
import { KeyValueStore } from '../../storage/repositories';
import { createTestDb } from '../../storage/__tests__/nodeSqlite';
import { flags } from '../config';
import {
  DEFAULT_OVERRIDES,
  OVERRIDES_KEY,
  burnInOverrideAllowed,
  effectiveFlags,
  effectiveIosVoiceFollowAudio,
  integrityHeadersEnabled,
  parseOverrides,
  useDiagnosticsOverrides,
} from '../diagnosticsOverrides';

let mockKv: KeyValueStore;
jest.mock('../db', () => ({ getRepositories: async () => ({ kv: mockKv }) }));

beforeEach(async () => {
  const db = createTestDb();
  await migrate(db);
  mockKv = new KeyValueStore(db);
  // hydrate() also clears the changes kept from before a late open, so no test inherits them.
  useDiagnosticsOverrides.getState().hydrate({});
  useDiagnosticsOverrides.setState({ ...DEFAULT_OVERRIDES, hydrated: false });
});

describe('diagnostics overrides', () => {
  it('validates stored values field by field', () => {
    expect(parseOverrides(null)).toEqual(DEFAULT_OVERRIDES);
    expect(parseOverrides({ iosVoiceFollowAudio: 'separate', burnIn: 'on', integrityHeaders: false })).toEqual({
      iosVoiceFollowAudio: 'separate',
      burnIn: 'on',
      integrityHeaders: false,
    });
    expect(parseOverrides({ iosVoiceFollowAudio: 'loud', burnIn: 'maybe', integrityHeaders: 'no' })).toEqual(DEFAULT_OVERRIDES);
  });

  it('persists every change to KV and hydrates it back', async () => {
    await useDiagnosticsOverrides.getState().set({ iosVoiceFollowAudio: 'separate' });
    await useDiagnosticsOverrides.getState().set({ integrityHeaders: false });
    expect(await mockKv.get(OVERRIDES_KEY, null)).toEqual({ iosVoiceFollowAudio: 'separate', burnIn: 'default', integrityHeaders: false });

    useDiagnosticsOverrides.setState(DEFAULT_OVERRIDES);
    useDiagnosticsOverrides.getState().hydrate(await mockKv.get(OVERRIDES_KEY, null));
    expect(effectiveIosVoiceFollowAudio()).toBe('separate');
    expect(integrityHeadersEnabled()).toBe(false);

    await useDiagnosticsOverrides.getState().reset();
    expect(await mockKv.get(OVERRIDES_KEY, null)).toEqual(DEFAULT_OVERRIDES);
    expect(effectiveIosVoiceFollowAudio()).toBe('shared'); // build default in tests
  });

  // Storage could not be opened at launch and opens later: the store never read the saved overrides.
  it('keeps the other stored overrides when one is set after a late open', async () => {
    await mockKv.set(OVERRIDES_KEY, { iosVoiceFollowAudio: 'separate', burnIn: 'on', integrityHeaders: false });
    await useDiagnosticsOverrides.getState().set({ burnIn: 'off' });
    const expected = { iosVoiceFollowAudio: 'separate', burnIn: 'off', integrityHeaders: false };
    expect(await mockKv.get(OVERRIDES_KEY, null)).toEqual(expected);
    expect(useDiagnosticsOverrides.getState()).toMatchObject(expected);
  });

  it('keeps both of two overrides set at once after a late open', async () => {
    await mockKv.set(OVERRIDES_KEY, { iosVoiceFollowAudio: 'separate' });
    const { set } = useDiagnosticsOverrides.getState();
    await Promise.all([set({ burnIn: 'on' }), set({ integrityHeaders: false })]);
    expect(await mockKv.get(OVERRIDES_KEY, null)).toEqual({ iosVoiceFollowAudio: 'separate', burnIn: 'on', integrityHeaders: false });
  });

  it('applies the burn-in override on top of the build flag when the build allows overrides', () => {
    expect(effectiveFlags(DEFAULT_OVERRIDES, true).burnIn).toBe(flags.burnIn);
    expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'on' }, true).burnIn).toBe(true);
    expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'off' }, true).burnIn).toBe(false);
    expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'on' }, true).voiceFollow).toBe(flags.voiceFollow);
  });

  it('ignores a stored burn-in override in a build without EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES=on (store builds)', () => {
    expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'on' }, false).burnIn).toBe(flags.burnIn);
    expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'off' }, false).burnIn).toBe(flags.burnIn);
  });

  it('reads the build-time override flag: only the exact value "on" allows overrides', () => {
    const prev = process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES;
    try {
      delete process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES;
      expect(burnInOverrideAllowed()).toBe(false);
      expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'on' }).burnIn).toBe(flags.burnIn);
      process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES = 'yes';
      expect(burnInOverrideAllowed()).toBe(false);
      process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES = 'on';
      expect(burnInOverrideAllowed()).toBe(true);
      expect(effectiveFlags({ ...DEFAULT_OVERRIDES, burnIn: 'on' }).burnIn).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES;
      else process.env.EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES = prev;
    }
  });
});
