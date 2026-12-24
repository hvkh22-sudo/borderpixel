/* Start-up guarantees: a storage or purchase failure never blocks the first screen, a paying user is
 * never shown the free tier, settings survive the app going to the background, and orphaned
 * recordings are registered (never deleted). */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { Alert, AppState, Platform } from 'react-native';

import { FREE_ACCESS, PRODUCT_IDS, type CustomerInfoLike } from '../../features/monetization/entitlements';
import { isAnyRecordingActive, isRecordingActive } from '../../features/recording/orphanRecovery';
import { currentLanguage, setLanguage, t } from '../../localization/i18n';
import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { DEFAULT_PROMPTER, DEFAULT_SETTINGS, useSettings, type SettingsState } from '../../state/settings';
import { SPEAKING_RATE_KEY, useSpeakingRate } from '../../state/speakingRate';
import { migrate } from '../../storage/migrations';
import { FolderRepository, KeyValueStore, RecordingRepository, ScriptRepository } from '../../storage/repositories';
import { createTestDb } from '../../storage/__tests__/nodeSqlite';
import { useBootstrap } from '../useBootstrap';

type Repos = {
  scripts: ScriptRepository;
  folders: FolderRepository;
  recordings: RecordingRepository;
  kv: KeyValueStore;
};

const mockState: {
  repos: Promise<Repos> | null;
  fetch: () => Promise<CustomerInfoLike | null>;
  listener: ((info: CustomerInfoLike) => void) | null;
  orphans: { name: string; uri: string }[];
  findOrphans: () => { name: string; uri: string }[];
  fileExists: (uri: string) => boolean;
  cleanExports: jest.Mock;
  cleanScratch: jest.Mock;
  cleanRecognizerPcm: jest.Mock;
  logged: [string, string, unknown][];
  subscribe: (cb: (info: CustomerInfoLike) => void) => () => void;
  videoInfo: ((uri: string) => Promise<{ durationMs: number; width: number; height: number }>) | null;
  transport: { onBackground(cb: () => void): () => void; onOptOut(cb: () => void): () => void } | null;
} = {
  repos: null,
  fetch: () => Promise.resolve(null),
  listener: null,
  orphans: [],
  findOrphans: () => mockState.orphans,
  fileExists: () => true,
  cleanExports: jest.fn(),
  cleanScratch: jest.fn(),
  cleanRecognizerPcm: jest.fn(),
  logged: [],
  subscribe: (cb) => {
    mockState.listener = cb;
    return () => {
      mockState.listener = null;
    };
  },
  videoInfo: null,
  transport: null,
};

jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  reloadAppAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('../../services/db', () => ({
  getRepositories: () => mockState.repos,
}));
jest.mock('../../services/purchases', () => ({
  fetchCustomerInfo: () => mockState.fetch(),
  subscribeCustomerInfo: (cb: (info: CustomerInfoLike) => void) => mockState.subscribe(cb),
}));
jest.mock('../../services/files', () => ({
  findOrphanRecordings: () => mockState.findOrphans(),
  fileExistsAt: (uri: string) => mockState.fileExists(uri),
  cleanExports: (...args: unknown[]) => mockState.cleanExports(...args),
  cleanScratch: (...args: unknown[]) => mockState.cleanScratch(...args),
  cleanRecognizerPcm: (...args: unknown[]) => mockState.cleanRecognizerPcm(...args),
}));
jest.mock('../../services/nativeMedia', () => ({
  PromptlyMedia: {
    isAvailable: () => mockState.videoInfo != null,
    getVideoInfo: (uri: string) => mockState.videoInfo!(uri),
  },
}));
// The real transport is a no-op without a provider; keep the callbacks bootstrap hands it.
jest.mock('../../services/analyticsTransport', () => {
  const actual = jest.requireActual('../../services/analyticsTransport');
  return {
    ...actual,
    installAnalyticsTransport: (deps: NonNullable<typeof mockState.transport>) => {
      mockState.transport = deps;
      return () => {};
    },
  };
});
jest.mock('../../services/diagnosticsLog', () => ({
  diagnosticsLog: { load: () => Promise.resolve() },
  logDiagnostic: (source: string, code: string, error?: unknown) => mockState.logged.push([source, code, error]),
}));

async function makeRepos(): Promise<Repos> {
  const db = createTestDb();
  await migrate(db);
  let n = 0;
  const deps = { db, newId: () => `id-${++n}`, now: () => 1_700_000_000_000 };
  return {
    scripts: new ScriptRepository(deps),
    folders: new FolderRepository(deps),
    recordings: new RecordingRepository(deps),
    kv: new KeyValueStore(db),
  };
}

const proInfo: CustomerInfoLike = {
  entitlements: {
    active: {
      pro: {
        isActive: true,
        productIdentifier: PRODUCT_IDS.annual,
        expirationDate: '2030-01-01T00:00:00Z',
        willRenew: true,
        billingIssueDetectedAt: null,
      },
    },
  },
  nonSubscriptionProductIds: [],
};

beforeEach(() => {
  mockState.repos = makeRepos();
  mockState.fetch = () => Promise.resolve(null);
  mockState.listener = null;
  mockState.orphans = [];
  mockState.findOrphans = () => mockState.orphans;
  mockState.fileExists = () => true;
  mockState.cleanExports = jest.fn();
  mockState.cleanScratch = jest.fn();
  mockState.cleanRecognizerPcm = jest.fn();
  mockState.logged = [];
  mockState.subscribe = (cb) => {
    mockState.listener = cb;
    return () => {
      mockState.listener = null;
    };
  };
  mockState.videoInfo = null;
  mockState.transport = null;
  useAccess.setState({
    access: FREE_ACCESS,
    loaded: false,
    usage: { voiceFollowSessionsUsed: 0 },
  });
  useSession.setState({ recoveredTakeIds: [], dataWiped: false });
});

// Unmount every hook between tests: a mounted one could still subscribe or write state later.
// The Jest AppState stub returns no subscription; record the listeners and hand back one.
let appStateListeners: ((s: string) => void)[] = [];
let appStateSpy: jest.SpyInstance;
beforeEach(() => {
  appStateListeners = [];
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
    appStateListeners.push(cb as (s: string) => void);
    return { remove() {} } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(async () => {
  await cleanup();
  appStateSpy.mockRestore();
});

describe('useBootstrap', () => {
  it('restores saved settings and usage, and becomes ready', async () => {
    const repos = await mockState.repos!;
    await repos.kv.set('settings.v1', {
      onboardingDone: true,
      analyticsEnabled: false,
    });
    await repos.kv.set('usage.voiceFollowSessions', 2);
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(useSettings.getState().onboardingDone).toBe(true);
    expect(useSettings.getState().hydrated).toBe(true);
    expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(2);
  });

  // F6: the app closed after (or instead of) saving a free Voice Follow take.
  it('counts a saved Voice Follow take that was left uncounted, once', async () => {
    const repos = await mockState.repos!;
    await repos.kv.set('usage.voiceFollowSessions', 2);
    await repos.kv.set('usage.voiceFollowPending.take_a', true);
    await repos.recordings.add({ scriptId: null, fileName: 'take_a.mp4', durationMs: 1000, width: 1080, height: 1920, status: 'ready' });
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(3));
    expect(await repos.kv.get('usage.voiceFollowSessions', 0)).toBe(3);
    expect(await repos.kv.keys('usage.voiceFollowPending.')).toEqual([]);
  });

  // iOS shows the app in the first preferred language it ships (here Hebrew, after Russian); the
  // in-app screens must follow it, not fall back to English because Russian has no dictionary.
  it('uses the first device language the app has a dictionary for', async () => {
    const localization = require('expo-localization') as { getLocales: () => unknown };
    const spy = jest.spyOn(localization, 'getLocales').mockReturnValue([
      { languageCode: 'ru', languageTag: 'ru-RU' },
      { languageCode: 'iw', languageTag: 'iw-IL' },
    ]);
    try {
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      expect(currentLanguage()).toBe('he');
      // Speech still defaults to the first device locale: the user may speak Russian on camera.
      expect(useSettings.getState().speechLocale).toBe('ru-RU');
    } finally {
      spy.mockRestore();
      setLanguage('en');
    }
  });

  // Android recreates the activity when the phone language changes and remounts the root in the
  // same JS runtime, whose I18nManager.isRTL was read at bundle load: a direction flip must reload JS.
  it('reloads when a remount in the same runtime follows a language change that flips the direction', async () => {
    const { reloadAppAsync } = require('expo') as { reloadAppAsync: jest.Mock };
    const localization = require('expo-localization') as { getLocales: () => unknown };
    const spy = jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageCode: 'en', languageTag: 'en-US' }]);
    try {
      const first = await renderHook(() => useBootstrap());
      await waitFor(() => expect(first.result.current.ready).toBe(true));
      await first.unmount();
      reloadAppAsync.mockClear(); // earlier tests in this runtime may have used another language

      spy.mockReturnValue([{ languageCode: 'he', languageTag: 'he-IL' }]);
      const second = await renderHook(() => useBootstrap());
      await waitFor(() => expect(second.result.current.ready).toBe(true));
      expect(currentLanguage()).toBe('he');
      expect(reloadAppAsync).toHaveBeenCalledTimes(1);
      await second.unmount();

      // Same language again (or StrictMode's double effect): no further reload.
      const third = await renderHook(() => useBootstrap());
      await waitFor(() => expect(third.result.current.ready).toBe(true));
      expect(reloadAppAsync).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
      setLanguage('en');
    }
  });

  it('still opens when the database cannot be opened', async () => {
    mockState.repos = Promise.reject(new Error('disk I/O error'));
    mockState.repos.catch(() => {});
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(useSettings.getState().hydrated).toBe(true);
    // Purchases are independent of storage: access is still settled.
    await waitFor(() => expect(useAccess.getState().loaded).toBe(true));
  });

  it('applies the free tier when purchases cannot be read and nothing else answered', async () => {
    mockState.fetch = () => Promise.reject(new Error('offline'));
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(useAccess.getState().loaded).toBe(true));
    expect(useAccess.getState().access.isPro).toBe(false);
  });

  it('never replaces Pro from the live listener with the free tier when the first fetch fails', async () => {
    let fail: (e: Error) => void = () => {};
    mockState.fetch = () => new Promise((_, reject) => (fail = reject));
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(mockState.listener).not.toBeNull());
    await act(async () => {
      mockState.listener!(proInfo);
    });
    expect(useAccess.getState().access.isPro).toBe(true);
    await act(async () => fail(new Error('offline')));
    expect(useAccess.getState().access.isPro).toBe(true);
  });

  it('shows Pro as soon as the stored purchase is read', async () => {
    mockState.fetch = () => Promise.resolve(proInfo);
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(useAccess.getState().access.isPro).toBe(true));
    expect(useAccess.getState().access.source).toBe('subscription');
  });

  it('registers recordings left by a killed session and reports them', async () => {
    mockState.orphans = [{ name: 'take_1.mp4', uri: 'file:///rec/take_1.mp4' }];
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.recovered).toBe(1));
    const repos = await mockState.repos!;
    expect([...(await repos.recordings.knownFileNames())]).toContain('take_1.mp4');
    // The registered take's id, so Home can drop it from the card once it is deleted.
    const [take] = await repos.recordings.list();
    expect(useSession.getState().recoveredTakeIds).toEqual([take!.id]);
  });

  it('does not offer recovered takes once Delete all has run while recovery was in flight', async () => {
    mockState.orphans = [{ name: 'take_3.mp4', uri: 'file:///rec/take_3.mp4' }];
    let finish!: () => void;
    let started = false;
    mockState.videoInfo = () =>
      new Promise((resolve) => {
        started = true;
        finish = () => resolve({ durationMs: 1000, width: 1080, height: 1920 });
      });
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(started).toBe(true));
    // Delete all finishes (and dismisses the card) while recovery still reads the file.
    useSession.getState().dismissRecovered();
    useSession.getState().markDataWiped();
    await act(async () => finish());
    await waitFor(async () => expect((await (await mockState.repos!).recordings.list()).length).toBe(1));
    await act(async () => {});
    expect(useSession.getState().recoveredTakeIds).toEqual([]);
  });

  it('saves a settings change at once when the app goes to the background', async () => {
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => {
      useSettings.getState().set({ onboardingDone: true });
    });
    // Before the 400 ms debounce runs, the OS suspends the app.
    await act(async () => {
      appStateListeners.forEach((l) => l('background'));
    });
    const repos = await mockState.repos!;
    await waitFor(async () => expect((await repos.kv.get<{ onboardingDone?: boolean }>('settings.v1', {})).onboardingDone).toBe(true));
  });

  // Storage down at launch must not switch a Hebrew user's Voice Follow and captions to English.
  it('defaults speech to the device language when the database cannot be opened', async () => {
    mockState.repos = Promise.reject(new Error('disk I/O error'));
    mockState.repos.catch(() => {});
    const localization = require('expo-localization') as { getLocales: () => unknown };
    const spy = jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageCode: 'he', languageTag: 'he-IL' }]);
    try {
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      expect(useSettings.getState().speechLocale).toBe('he-IL');
    } finally {
      spy.mockRestore();
      setLanguage('en');
    }
  });

  it('logs a database that cannot be opened to the diagnostics log', async () => {
    const err = new Error('disk I/O error');
    mockState.repos = Promise.reject(err);
    mockState.repos.catch(() => {});
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(mockState.logged).toContainEqual(['storage', 'bootstrap_storage_failed', err]);
  });

  // The first open fails at launch, a later one in the same session works (getRepositories retries):
  // the next take's pace sample must join the saved history, not replace it.
  describe('speaking pace after storage opens late', () => {
    const old = [
      { wpm: 150, at: 1_000, source: 'voice' as const },
      { wpm: 160, at: 2_000, source: 'timed' as const },
    ];
    const next = { wpm: 170, at: 3_000, source: 'voice' as const };

    async function launchWithFailedOpen(): Promise<Repos> {
      const working = mockState.repos!;
      const repos = await working;
      await repos.kv.set(SPEAKING_RATE_KEY, { version: 1, samples: old });
      useSpeakingRate.getState().reset();
      mockState.repos = Promise.reject(new Error('disk I/O error'));
      mockState.repos.catch(() => {});
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      mockState.repos = working;
      return repos;
    }

    it('keeps the saved samples and adds the new one', async () => {
      const repos = await launchWithFailedOpen();
      await act(async () => {
        await useSpeakingRate.getState().record(next);
      });
      expect((await repos.kv.get<{ samples: unknown[] }>(SPEAKING_RATE_KEY, { samples: [] })).samples).toEqual([...old, next]);
      expect(useSpeakingRate.getState().history.samples).toEqual([...old, next]);
    });

    // Delete all clears storage, then resets the store: a read that started before it must not write
    // the wiped history back.
    it('does not write the old history back when Delete all runs while it is being read', async () => {
      const repos = await launchWithFailedOpen();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const realGet = repos.kv.get.bind(repos.kv);
      const get = jest.spyOn(repos.kv, 'get').mockImplementationOnce(async (k, f) => {
        const v = await realGet(k, f);
        await gate;
        return v;
      });
      let recorded!: Promise<void>;
      await act(async () => {
        recorded = useSpeakingRate.getState().record(next);
      });
      await repos.kv.set(SPEAKING_RATE_KEY, null); // Delete all clears storage...
      useSpeakingRate.getState().reset(); // ...then resets the store
      release();
      await act(async () => {
        await recorded;
      });
      get.mockRestore();
      expect(await repos.kv.get(SPEAKING_RATE_KEY, null)).toBeNull();
      expect(useSpeakingRate.getState().history.samples).toEqual([]);
    });

    it('writes nothing while the saved history cannot be read', async () => {
      const repos = await launchWithFailedOpen();
      const get = jest.spyOn(repos.kv, 'get').mockRejectedValueOnce(new Error('disk I/O error'));
      await act(async () => {
        await useSpeakingRate.getState().record(next);
      });
      get.mockRestore();
      expect((await repos.kv.get<{ samples: unknown[] }>(SPEAKING_RATE_KEY, { samples: [] })).samples).toEqual(old);
      // Kept in memory and saved with the next take once the history can be read.
      const later = { wpm: 180, at: 4_000, source: 'timed' as const };
      await act(async () => {
        await useSpeakingRate.getState().record(later);
      });
      expect((await repos.kv.get<{ samples: unknown[] }>(SPEAKING_RATE_KEY, { samples: [] })).samples).toEqual([...old, next, later]);
    });
  });

  describe('settings changed when storage opens late', () => {
    type Saved = Partial<SettingsState>;
    const saved: Saved = {
      onboardingDone: true,
      captionWordHighlight: true,
      prompter: { ...DEFAULT_PROMPTER, fontSize: 40, wpm: 120 },
      camera: { ...DEFAULT_SETTINGS.camera, position: 'back' },
    };

    async function launchWithFailedOpen() {
      const working = mockState.repos!;
      const repos = await working;
      await repos.kv.set('settings.v1', saved);
      useSettings.setState({ ...DEFAULT_SETTINGS });
      mockState.repos = Promise.reject(new Error('disk I/O error'));
      mockState.repos.catch(() => {});
      const view = await renderHook(() => useBootstrap());
      await waitFor(() => expect(view.result.current.ready).toBe(true));
      return { repos, view, open: () => void (mockState.repos = working) };
    }

    const background = () =>
      act(async () => {
        appStateListeners.forEach((l) => l('background'));
      });

    it('writes the change once storage is ready, over what was stored', async () => {
      const { repos, open } = await launchWithFailedOpen();
      await act(async () => {
        useSettings.getState().set({ analyticsEnabled: true });
        useSettings.getState().setPrompter({ wpm: 180 });
      });
      // Still not open: nothing can be written, and nothing is lost.
      await background();
      open();
      await background();
      const expected = {
        onboardingDone: true,
        captionWordHighlight: true,
        analyticsEnabled: true,
        prompter: { fontSize: 40, wpm: 180 },
        camera: { position: 'back' },
      };
      await waitFor(async () => expect(await repos.kv.get<Saved>('settings.v1', {})).toMatchObject(expected));
      // The screens show the stored settings too, not the defaults of the failed launch.
      expect(useSettings.getState()).toMatchObject(expected);
    });

    it('does not bring back the stored settings when Delete all ran meanwhile', async () => {
      const { repos, open } = await launchWithFailedOpen();
      await act(async () => {
        useSettings.getState().set({ analyticsEnabled: true });
      });
      open();
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const realGet = repos.kv.get.bind(repos.kv);
      const get = jest.spyOn(repos.kv, 'get').mockImplementationOnce(async (k, f) => {
        const v = await realGet(k, f);
        await gate;
        return v;
      });
      await background();
      await waitFor(() => expect(get).toHaveBeenCalled());
      await act(async () => {
        await repos.kv.clearAllExcept([]);
        useSettings.getState().reset();
        release();
      });
      await background();
      await waitFor(async () => expect((await repos.kv.get<Saved>('settings.v1', {})).analyticsEnabled).toBe(false));
      expect((await repos.kv.get<Saved>('settings.v1', {})).captionWordHighlight).toBe(false);
      expect(useSettings.getState().prompter.fontSize).toBe(DEFAULT_PROMPTER.fontSize);
    });

    it('writes nothing when nothing was changed', async () => {
      const { repos, view, open } = await launchWithFailedOpen();
      const write = jest.spyOn(repos.kv, 'set');
      open();
      await background();
      await view.unmount();
      expect(write).not.toHaveBeenCalledWith('settings.v1', expect.anything());
    });
  });

  it('logs a settings save that fails, once per session', async () => {
    const repos = await mockState.repos!;
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    const err = new Error('database or disk is full');
    jest.spyOn(repos.kv, 'set').mockRejectedValue(err);
    for (const onboardingDone of [true, false]) {
      await act(async () => {
        useSettings.getState().set({ onboardingDone });
      });
      await act(async () => {
        appStateListeners.forEach((l) => l('background'));
      });
    }
    await waitFor(() => expect(mockState.logged).toContainEqual(['storage', 'settings_save_failed', err]));
    expect(mockState.logged.filter((l) => l[1] === 'settings_save_failed')).toHaveLength(1);
  });

  // A full phone: the change must not be lost for the next launch (onboarding or AI consent
  // reappearing). Retried by a timer and on background; the user is told once per failure streak.
  describe('settings save that fails', () => {
    const settle = () =>
      act(async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve();
      });
    const background = () =>
      act(async () => {
        appStateListeners.forEach((l) => l('background'));
      });
    const advance = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });
    let alertSpy: jest.SpyInstance;
    beforeEach(() => {
      alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    });
    afterEach(() => {
      jest.useRealTimers();
      alertSpy.mockRestore();
    });

    async function failingStart() {
      const repos = await mockState.repos!;
      const view = await renderHook(() => useBootstrap());
      await waitFor(() => expect(view.result.current.ready).toBe(true));
      jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
      const realSet = repos.kv.set.bind(repos.kv);
      const err = new Error('database or disk is full');
      const setSpy = jest.spyOn(repos.kv, 'set').mockRejectedValue(err);
      await act(async () => {
        useSettings.getState().set({ onboardingDone: true });
      });
      await advance(400);
      await settle();
      expect(setSpy).toHaveBeenCalledTimes(1);
      return { repos, view, realSet, setSpy, err };
    }
    const saveFailedLogs = () => mockState.logged.filter((l) => l[1] === 'settings_save_failed');

    it('retries by timer and on background until stored, telling the user once', async () => {
      const { repos, realSet, setSpy, err } = await failingStart();
      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(alertSpy.mock.calls[0][0]).toBe(t('settings.saveFailed'));
      expect(saveFailedLogs()).toEqual([['storage', 'settings_save_failed', err]]);

      // The retry timer writes again.
      await advance(5000);
      await settle();
      expect(setSpy).toHaveBeenCalledTimes(2);
      // Going to the background writes again although no debounce is pending.
      await background();
      await settle();
      expect(setSpy).toHaveBeenCalledTimes(3);
      expect(alertSpy).toHaveBeenCalledTimes(1);
      expect(saveFailedLogs()).toHaveLength(1);

      // Space freed: the next retry stores the settings, and nothing more is written after that.
      setSpy.mockImplementation(realSet);
      await advance(60_000);
      await settle();
      expect((await repos.kv.get<{ onboardingDone?: boolean }>('settings.v1', {})).onboardingDone).toBe(true);
      const calls = setSpy.mock.calls.length;
      await advance(10 * 60_000);
      await background();
      await settle();
      expect(setSpy).toHaveBeenCalledTimes(calls);
      expect(alertSpy).toHaveBeenCalledTimes(1);
    });

    it('stores the settings when the app goes to the background once writing works again', async () => {
      const { repos, realSet, setSpy } = await failingStart();
      setSpy.mockImplementation(realSet);
      await background();
      await settle();
      expect((await repos.kv.get<{ onboardingDone?: boolean }>('settings.v1', {})).onboardingDone).toBe(true);
    });

    it('starts a new streak after a successful save: logged and told again', async () => {
      const { realSet, setSpy, err } = await failingStart();
      setSpy.mockImplementation(realSet);
      await advance(5000);
      await settle();
      setSpy.mockRejectedValue(err);
      await act(async () => {
        useSettings.getState().set({ onboardingDone: false });
      });
      await advance(400);
      await settle();
      expect(alertSpy).toHaveBeenCalledTimes(2);
      expect(saveFailedLogs()).toHaveLength(2);
    });

    it('writes a change made less than the debounce before unmount', async () => {
      const repos = await mockState.repos!;
      const view = await renderHook(() => useBootstrap());
      await waitFor(() => expect(view.result.current.ready).toBe(true));
      jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
      const setSpy = jest.spyOn(repos.kv, 'set');
      await act(async () => {
        useSettings.getState().set({ onboardingDone: true });
      });
      await advance(100);
      await act(async () => {
        view.unmount();
      });
      await advance(1000);
      await settle();
      expect(setSpy).toHaveBeenCalledTimes(1);
    });

    it('stops retrying after unmount', async () => {
      const { view, setSpy } = await failingStart();
      await act(async () => {
        view.unmount();
      });
      await settle();
      // Unmount makes one last attempt at the unsaved change, then nothing retries.
      expect(setSpy).toHaveBeenCalledTimes(2);
      await advance(10 * 60_000);
      await settle();
      expect(setSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('logs a failed orphan recovery and still cleans exports', async () => {
    const err = new Error('EACCES');
    mockState.findOrphans = () => {
      throw err;
    };
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.logged).toContainEqual(['storage', 'orphan_recovery_failed', err]));
    await waitFor(() => expect(mockState.cleanExports).toHaveBeenCalled());
  });

  it('logs a failed purge of deleted scripts', async () => {
    const repos = await mockState.repos!;
    const err = new Error('SQLITE_BUSY');
    jest.spyOn(repos.scripts, 'purgeDeleted').mockRejectedValue(err);
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.logged).toContainEqual(['storage', 'purge_deleted_failed', err]));
  });

  it('cleans old exports at launch and logs a clean-up that throws', async () => {
    const err = new Error('ENOENT');
    mockState.cleanExports = jest.fn(() => {
      throw err;
    });
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.logged).toContainEqual(['storage', 'export_cleanup_failed', err]));
    expect(mockState.cleanExports).toHaveBeenCalledWith(24 * 60 * 60 * 1000);
  });

  // A partial mux output left by an app killed mid-mux would otherwise stay in the cache for good.
  it('cleans stale scratch files at launch, keeping those of a take in progress', async () => {
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.cleanScratch).toHaveBeenCalledWith(10 * 60 * 1000, isRecordingActive));
  });

  it('logs a scratch clean-up that throws and still cleans exports', async () => {
    const err = new Error('EACCES');
    mockState.cleanScratch = jest.fn(() => {
      throw err;
    });
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.logged).toContainEqual(['storage', 'scratch_cleanup_failed', err]));
    expect(mockState.cleanExports).toHaveBeenCalled();
  });

  // Android Voice Follow's raw mic stream (cache/temp_<uuid>.pcm) left by a take killed mid-recording.
  it('cleans stale recognizer audio at launch, never while a take is being recorded', async () => {
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.cleanRecognizerPcm).toHaveBeenCalledWith(10 * 60 * 1000, isAnyRecordingActive));
  });

  it('logs a recognizer audio clean-up that throws and still cleans scratch', async () => {
    const err = new Error('EACCES');
    mockState.cleanRecognizerPcm = jest.fn(() => {
      throw err;
    });
    await renderHook(() => useBootstrap());
    await waitFor(() => expect(mockState.logged).toContainEqual(['storage', 'recognizer_audio_cleanup_failed', err]));
    expect(mockState.cleanScratch).toHaveBeenCalled();
  });

  it('logs nothing when every start-up step succeeds', async () => {
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(mockState.cleanExports).toHaveBeenCalled());
    expect(mockState.logged).toEqual([]);
  });

  // The free Voice Follow counter: a corrupt stored value must not show a wrong trial count.
  it.each([['abc'], [-3], [2.5], [{ n: 1 }]])('treats a corrupt usage value %p as 0', async (stored) => {
    const repos = await mockState.repos!;
    await repos.kv.set('usage.voiceFollowSessions', stored);
    useAccess.setState({ usage: { voiceFollowSessionsUsed: 5 } });
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(useAccess.getState().usage.voiceFollowSessionsUsed).toBe(0);
  });

  it('saves quick settings changes once, after the debounce, and not on return to the foreground', async () => {
    const repos = await mockState.repos!;
    const setSpy = jest.spyOn(repos.kv, 'set');
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => {
      useSettings.getState().set({ onboardingDone: true });
      useSettings.getState().set({ onboardingDone: false });
      appStateListeners.forEach((l) => l('active'));
    });
    expect(setSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(setSpy).toHaveBeenCalledTimes(1));
    expect((await repos.kv.get<{ onboardingDone?: boolean }>('settings.v1', {})).onboardingDone).toBe(false);
    // Nothing pending: going to the background writes nothing more.
    await act(async () => {
      appStateListeners.forEach((l) => l('background'));
    });
    expect(setSpy).toHaveBeenCalledTimes(1);
  });

  // Android 14+ with Regional preferences reports "en-US-u-fw-mon"; earlier builds stored it as
  // "EN-US-U-FW-MON", which Settings listed next to en-US and handed to the recognizer.
  it('defaults speech to language-region when the device tag has Unicode extensions', async () => {
    const localization = require('expo-localization') as { getLocales: () => unknown };
    const spy = jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageCode: 'en', languageTag: 'en-US-u-fw-mon' }]);
    try {
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      expect(useSettings.getState().speechLocale).toBe('en-US');
    } finally {
      spy.mockRestore();
      setLanguage('en');
    }
  });

  it('repairs a saved locale with extensions stored by earlier builds (EN-US-U-FW-MON -> en-US)', async () => {
    const repos = await mockState.repos!;
    await repos.kv.set('settings.v1', { speechLocale: 'EN-US-U-FW-MON' });
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(useSettings.getState().speechLocale).toBe('en-US');
  });

  it('defaults speech to en-US when the device reports no locale', async () => {
    const localization = require('expo-localization') as { getLocales: () => unknown };
    const spy = jest.spyOn(localization, 'getLocales').mockReturnValue([]);
    try {
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      expect(useSettings.getState().speechLocale).toBe('en-US');
    } finally {
      spy.mockRestore();
      setLanguage('en');
    }
  });

  // iOS appends the device region to a language without regional variants ("he-US"), and
  // SFSpeechRecognizer rejects anything but its exact supported locales.
  describe('speech locale the recognizer supports (iOS)', () => {
    const speech = (require('expo-speech-recognition') as {
      ExpoSpeechRecognitionModule: { getSupportedLocales: () => Promise<{ locales: string[]; installedLocales: string[] }> };
    }).ExpoSpeechRecognitionModule;
    const localization = require('expo-localization') as { getLocales: () => unknown };
    let localesSpy: jest.SpyInstance;
    const supported = (locales: string[]) =>
      jest.spyOn(speech, 'getSupportedLocales').mockResolvedValue({ locales, installedLocales: locales });

    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'ios');
      localesSpy = jest.spyOn(localization, 'getLocales').mockReturnValue([{ languageCode: 'he', languageTag: 'he-US' }]);
    });
    afterEach(() => {
      localesSpy.mockRestore();
      if (jest.isMockFunction(speech.getSupportedLocales)) speech.getSupportedLocales.mockRestore();
      setLanguage('en');
    });

    it('defaults to the language\'s supported region (he-US -> he-IL) without delaying the first screen', async () => {
      let answer: (v: { locales: string[]; installedLocales: string[] }) => void = () => {};
      jest.spyOn(speech, 'getSupportedLocales').mockReturnValue(new Promise((res) => (answer = res)));
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      expect(useSettings.getState().speechLocale).toBe('he-US');
      await act(async () => answer({ locales: ['en-US', 'he-IL'], installedLocales: [] }));
      await waitFor(() => expect(useSettings.getState().speechLocale).toBe('he-IL'));
    });

    it('also aligns the device default when the database cannot be opened (he-US -> he-IL)', async () => {
      supported(['en-US', 'he-IL']);
      mockState.repos = Promise.reject(new Error('disk I/O error'));
      mockState.repos.catch(() => {});
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      await waitFor(() => expect(useSettings.getState().speechLocale).toBe('he-IL'));
    });

    it('repairs a saved locale the recognizer does not support to the same language (en-IL -> en-US)', async () => {
      supported(['en-GB', 'en-US', 'he-IL']);
      const repos = await mockState.repos!;
      await repos.kv.set('settings.v1', { speechLocale: 'en-IL' });
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      await waitFor(() => expect(useSettings.getState().speechLocale).toBe('en-US'));
    });

    it('never changes a saved pick to another language, and keeps a supported one', async () => {
      const spy = supported(['en-US', 'he-IL']);
      const repos = await mockState.repos!;
      await repos.kv.set('settings.v1', { speechLocale: 'fr-FR' });
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      await waitFor(() => expect(spy).toHaveBeenCalled());
      await act(async () => {});
      expect(useSettings.getState().speechLocale).toBe('fr-FR');
    });

    it('does not overwrite a locale the user picked while the list was loading', async () => {
      let answer: (v: { locales: string[]; installedLocales: string[] }) => void = () => {};
      jest.spyOn(speech, 'getSupportedLocales').mockReturnValue(new Promise((res) => (answer = res)));
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      await act(async () => useSettings.getState().set({ speechLocale: 'en-GB' }));
      await act(async () => answer({ locales: ['en-US', 'he-IL'], installedLocales: [] }));
      expect(useSettings.getState().speechLocale).toBe('en-GB');
    });

    it('keeps the tag and still opens when the list cannot be read', async () => {
      jest.spyOn(speech, 'getSupportedLocales').mockRejectedValue(new Error('unavailable'));
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      await act(async () => {});
      expect(useSettings.getState().speechLocale).toBe('he-US');
    });

    it('leaves the tag alone on Android, where the list covers on-device models only', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      const spy = supported(['en-US', 'he-IL']);
      const { result } = await renderHook(() => useBootstrap());
      await waitFor(() => expect(result.current.ready).toBe(true));
      await act(async () => {});
      expect(useSettings.getState().speechLocale).toBe('he-US');
      expect(spy).not.toHaveBeenCalled();
    });
  });

  it('reads a recovered take\'s duration from the native module when it is available', async () => {
    mockState.orphans = [{ name: 'take_2.mp4', uri: 'file:///rec/take_2.mp4' }];
    mockState.videoInfo = async () => ({ durationMs: 4200, width: 1080, height: 1920 });
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.recovered).toBe(1));
    const repos = await mockState.repos!;
    const [rec] = await repos.recordings.list();
    expect(rec).toMatchObject({ fileName: 'take_2.mp4', durationMs: 4200, width: 1080 });
  });

  it('still opens and settles access when purchases cannot be set up', async () => {
    mockState.subscribe = () => {
      throw new Error('not configured');
    };
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(useAccess.getState().loaded).toBe(true));
  });

  it('leaves no purchase listener behind when unmounted before start-up finishes', async () => {
    let open: (r: Repos) => void = () => {};
    const repos = await makeRepos();
    mockState.repos = new Promise((res) => (open = res));
    const { result, unmount } = await renderHook(() => useBootstrap());
    await unmount();
    await act(async () => open(repos));
    await waitFor(() => expect(mockState.cleanExports).toHaveBeenCalled());
    expect(mockState.listener).toBeNull();
    expect(result.current.ready).toBe(false);
  });

  it('flushes analytics on background only and drops them on opt-out only', async () => {
    const { result } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    const t = mockState.transport!;
    const flush = jest.fn();
    const stop = t.onBackground(flush);
    await act(async () => {
      appStateListeners.forEach((l) => l('inactive'));
    });
    expect(flush).not.toHaveBeenCalled();
    await act(async () => {
      appStateListeners.forEach((l) => l('background'));
    });
    expect(flush).toHaveBeenCalledTimes(1);
    stop();
    const optOut = jest.fn();
    const unsub = t.onOptOut(optOut);
    await act(async () => {
      useSettings.getState().set({ analyticsEnabled: true });
      useSettings.getState().set({ analyticsEnabled: false });
      useSettings.getState().set({ analyticsEnabled: false });
    });
    expect(optOut).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('stops listening for purchases after unmount', async () => {
    const { result, unmount } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(mockState.listener).not.toBeNull());
    await unmount();
    // Effect clean-up runs after the unmount commit.
    await waitFor(() => expect(mockState.listener).toBeNull());
  });
});
