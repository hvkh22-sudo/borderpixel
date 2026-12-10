/* Start-up guarantees: a storage or purchase failure never blocks the first screen, a paying user is
 * never shown the free tier, settings survive the app going to the background, and orphaned
 * recordings are registered (never deleted). */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

import { FREE_ACCESS, PRODUCT_IDS, type CustomerInfoLike } from '../../features/monetization/entitlements';
import { currentLanguage, setLanguage } from '../../localization/i18n';
import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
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
} = {
  repos: null,
  fetch: () => Promise.resolve(null),
  listener: null,
  orphans: [],
};

jest.mock('../../services/db', () => ({
  getRepositories: () => mockState.repos,
}));
jest.mock('../../services/purchases', () => ({
  fetchCustomerInfo: () => mockState.fetch(),
  subscribeCustomerInfo: (cb: (info: CustomerInfoLike) => void) => {
    mockState.listener = cb;
    return () => {
      mockState.listener = null;
    };
  },
}));
jest.mock('../../services/files', () => ({
  findOrphanRecordings: () => mockState.orphans,
  cleanExports: jest.fn(),
}));
jest.mock('../../services/nativeMedia', () => ({
  PromptlyMedia: { isAvailable: () => false },
}));
jest.mock('../../services/diagnosticsLog', () => ({
  diagnosticsLog: { load: () => Promise.resolve() },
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
  useAccess.setState({
    access: FREE_ACCESS,
    loaded: false,
    usage: { voiceFollowSessionsUsed: 0 },
  });
  useSession.setState({ recoveredTakes: 0 });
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
    expect(useSession.getState().recoveredTakes).toBe(1);
    const repos = await mockState.repos!;
    expect([...(await repos.recordings.knownFileNames())]).toContain('take_1.mp4');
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

  it('stops listening for purchases after unmount', async () => {
    const { result, unmount } = await renderHook(() => useBootstrap());
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(mockState.listener).not.toBeNull());
    await unmount();
    // Effect clean-up runs after the unmount commit.
    await waitFor(() => expect(mockState.listener).toBeNull());
  });
});
