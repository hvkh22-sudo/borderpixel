/**
 * @jest-environment node
 */
/*
 * "Delete all my data" with a captions editor holding unsaved edits lower in the stack, against
 * Expo Router's real stack and its real usePreventRemove (the setup file mocks it for other screens).
 * Stack: [index, captions/[id] (dirty), settings/index, settings/privacy], reachable from the editor
 * through "Speech language". dismissTo('/') removes every route above Home, and Expo Router asks each
 * removed route with a leave guard. Before the fix, the editor's guard blocked the pop and asked
 * "Unsaved captions" over Privacy for a take that had just been deleted: Save wrote to a deleted
 * row and Cancel left the stale screens in place.
 */
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Alert, Pressable, Text } from 'react-native';

import { t } from '../../localization/i18n';
import { useAccess } from '../../state/access';
import { useSession } from '../../state/session';
import { useSettings } from '../../state/settings';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { createRepos } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('expo-router/react-navigation', () => jest.requireActual('expo-router/react-navigation'));
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  deleteRecordingFile: jest.fn(),
  wipeLocalFiles: () => 0,
}));
const mockPick = jest.fn(async (): Promise<string | null> => null);
jest.mock('../../services/backupImport', () => ({ pickBackupText: () => mockPick() }));
const mockShare = jest.fn(async (..._a: unknown[]) => 'shared');
jest.mock('../../services/backupExport', () => ({ shareScriptsBackup: (...a: unknown[]) => mockShare(...a) }));
jest.mock('../../services/purchases', () => ({ purchasesAvailable: () => false, appUserId: async () => null }));
jest.mock('../../features/recording/finalizeTake', () => ({
  ...jest.requireActual('../../features/recording/finalizeTake'),
  canRestoreAudio: () => false,
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  useEvent: (_p: unknown, _e: string, initial: unknown) => initial,
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

// Load (and, on a cold Jest cache, transform) the screens once, outside the tests' time budget.
beforeAll(() => {
  require('../index');
  require('../captions/[id]');
  require('../settings/privacy');
}, 60_000);

beforeEach(async () => {
  mockRepos = await createRepos();
  useSession.setState(useSession.getInitialState());
  useAccess.setState({ loaded: true });
  useSettings.getState().hydrate({ onboardingDone: true });
});

afterEach(() => jest.restoreAllMocks());

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

function routes() {
  return {
    _layout: { default: Layout, unstable_settings: { initialRouteName: 'index' } },
    // The real Home: it is what turns the leave guards back on once Delete all has reached it.
    index: require('../index').default,
    'captions/[id]': require('../captions/[id]').default,
    'settings/index': () => (
      <Pressable accessibilityRole="button" testID="open-privacy" onPress={() => router.push('/settings/privacy')}>
        <Text>Settings</Text>
      </Pressable>
    ),
    'settings/privacy': require('../settings/privacy').default,
  };
}

type NavState = { routes: { name: string; state?: NavState }[] };
/** Route names of the app's Stack (the router state wraps it in a '__root' route). */
const stackRouteNames = (state: NavState | undefined) => state?.routes[0]?.state?.routes.map((r) => r.name);
const alertTitles = (alert: jest.SpyInstance) => alert.mock.calls.map((c) => c[0] as string);
const UNSAVED_CAPTIONS = t('captions.unsavedTitle');

/** A take with saved captions, opened in the editor and edited (unsaved), then Settings › Privacy. */
async function openDirtyCaptionsUnderPrivacy() {
  const s = await mockRepos.scripts.create({ title: 'T', body: 'hello there' });
  const take = await mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'hello' }], 'clean', 'lower');
  const r = await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push(`/captions/${take.id}`));
  await fireEvent.changeText(await screen.findByDisplayValue('hello'), 'hello!');
  // "Speech language" on the editor pushes Settings over it.
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'captions/[id]', 'settings/index', 'settings/privacy']);
  return { r, take };
}

async function confirmDeleteAll(alert: jest.SpyInstance) {
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls.at(-1)![2] as { style?: string; onPress?: () => Promise<void> }[];
  await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
}

it('returns to Home after Delete all without asking about unsaved captions of the deleted take', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { r, take } = await openDirtyCaptionsUnderPrivacy();

  const realDismissTo = router.dismissTo;
  const wipedAtDismiss: boolean[] = [];
  const dismissTo = jest.spyOn(router, 'dismissTo').mockImplementation((...args) => {
    wipedAtDismiss.push(useSession.getState().dataWiped);
    realDismissTo(...args);
  });

  await confirmDeleteAll(alert);

  // Set before dismissTo asks the routes it removes, and cleared once Home is focused again.
  expect(dismissTo).toHaveBeenCalledWith('/');
  expect(wipedAtDismiss).toEqual([true]);
  expect(useSession.getState().dataWiped).toBe(false);
  expect(alertTitles(alert)).not.toContain(UNSAVED_CAPTIONS);
  expect(alert).toHaveBeenLastCalledWith('All data deleted', undefined, [{ text: 'OK' }]);
  expect(await mockRepos.recordings.get(take.id)).toBeNull();
  expect(screen.getByTestId('home-create')).toBeTruthy();
  expect(r.getPathname()).toBe('/');
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
});

it('still asks about unsaved captions when the editor is left any other way', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { r } = await openDirtyCaptionsUnderPrivacy();

  await act(async () => router.dismissTo('/'));

  expect(alertTitles(alert)).toEqual([UNSAVED_CAPTIONS]);
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'captions/[id]', 'settings/index', 'settings/privacy']);
});

it('asks about unsaved captions again for edits made after Delete all reached Home', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await openDirtyCaptionsUnderPrivacy();
  await confirmDeleteAll(alert);
  expect(useSession.getState().dataWiped).toBe(false);

  // A new take and captions, edited and left with Back.
  const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'new.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'again' }], 'clean', 'lower');
  await act(async () => router.push(`/captions/${take.id}`));
  await fireEvent.changeText(await screen.findByDisplayValue('again'), 'again!');
  alert.mockClear();
  await act(async () => router.back());

  expect(alertTitles(alert)).toEqual([UNSAVED_CAPTIONS]);
});

/**
 * Settings › Privacy over Home, with the start of Delete all held until `release` is called (the
 * first storage read it makes waits), so Back can be pressed while it is running.
 */
async function startHeldDeleteAllFromPrivacy(alert: jest.SpyInstance) {
  const r = await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'settings/index', 'settings/privacy']);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const list = mockRepos.recordings.list.bind(mockRepos.recordings);
  jest.spyOn(mockRepos.recordings, 'list').mockImplementationOnce(async (...args) => {
    await gate;
    return list(...args);
  });

  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls.at(-1)![2] as { style?: string; onPress?: () => Promise<void> }[];
  let done!: Promise<void>;
  await act(async () => {
    done = buttons.find((b) => b.style === 'destructive')!.onPress!();
  });
  return { r, release, done };
}

it('stays on Privacy when Back is pressed while Delete all is running, then returns to Home with the leave guards on', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { r, release, done } = await startHeldDeleteAllFromPrivacy(alert);

  // Android Back, twice: before the fix this reached Home before the delete was done, so dismissTo
  // later had nothing to remove, Home's focus never changed and the leave guards stayed off.
  await act(async () => router.back());
  await act(async () => router.back());
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'settings/index', 'settings/privacy']);
  expect(screen.getByLabelText('Delete all my data')).toBeDisabled();

  await act(async () => {
    release();
    await done;
  });

  expect(alert).toHaveBeenLastCalledWith('All data deleted', undefined, [{ text: 'OK' }]);
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
  expect(useSession.getState().dataWiped).toBe(false);
});

it('does not start a script import while Delete all is running', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockPick.mockClear();
  const { release, done } = await startHeldDeleteAllFromPrivacy(alert);
  // The import would otherwise write its rows into the storage being wiped.
  await act(async () => fireEvent.press(screen.getByTestId('privacy-import-scripts')));
  expect(mockPick).not.toHaveBeenCalled();
  await act(async () => {
    release();
    await done;
  });
});

it('stays on Privacy, with Delete all available again, when Delete all fails', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(mockRepos.folders, 'clearAll').mockRejectedValueOnce(new Error('disk'));
  const { r, release, done } = await startHeldDeleteAllFromPrivacy(alert);
  await act(async () => {
    release();
    await done;
  });

  expect(alert).toHaveBeenLastCalledWith(t('errors.generic'), undefined, [{ text: 'OK' }]);
  expect(useSession.getState().dataWiped).toBe(false);
  expect(screen.getByLabelText('Delete all my data')).toBeEnabled();
  // Leaving works again.
  await act(async () => router.back());
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'settings/index']);
});

it('turns the leave guards back on, and reloads its lists, when Delete all ends with Home already in focus', async () => {
  await renderRouter(routes(), { initialUrl: '/' });
  expect(screen.getByTestId('home-create')).toBeTruthy();
  // Stored after Home's focus load, as when the delete ran while Home was already showing.
  await mockRepos.scripts.create({ title: 'Written meanwhile', body: 'some words here' });
  expect(screen.queryByText('Written meanwhile')).toBeNull();

  await act(async () => useSession.getState().markDataWiped());

  expect(useSession.getState().dataWiped).toBe(false);
  expect(await screen.findByText('Written meanwhile')).toBeTruthy();
});

/**
 * Settings › Privacy over Home with a backup import whose write is held until `release` is called,
 * as when the import's transaction is still writing.
 */
async function startHeldImportFromPrivacy() {
  const r = await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  const backup = require('../../storage/backup') as typeof import('../../storage/backup');
  const source = await createRepos();
  await source.scripts.create({ title: 'From the backup', body: 'imported words' });
  mockPick.mockResolvedValueOnce(backup.serializeBackup(await backup.collectBackup(source as never), Date.UTC(2026, 11, 22)));

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const realImport = backup.importBackup;
  jest.spyOn(backup, 'importBackup').mockImplementationOnce(async (...args) => {
    await gate;
    return realImport(...args);
  });
  await act(async () => fireEvent.press(screen.getByTestId('privacy-import-scripts')));
  return { r, release };
}

// Bug hunt 2026-12-22: Delete all could start while a backup import was still writing; the import's
// transaction made it fail part way (a take's file deleted, its row kept) with a generic error.
it('does not start Delete all while a backup import is running', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const s = await mockRepos.scripts.create({ title: 'Mine', body: 'keep me' });
  const { release } = await startHeldImportFromPrivacy();

  expect(screen.getByLabelText('Delete all my data')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  expect(alertTitles(alert)).not.toContain(t('privacy.deleteAll'));

  await act(async () => release());
  expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
  expect(screen.getByLabelText('Delete all my data')).toBeEnabled();
});

it('refuses a confirmed Delete all when an import started after the confirmation was shown', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const s = await mockRepos.scripts.create({ title: 'Mine', body: 'keep me' });
  const r = await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls.at(-1)![2] as { style?: string; onPress?: () => Promise<void> }[];

  let resolvePick!: (v: string | null) => void;
  mockPick.mockImplementationOnce(() => new Promise((res) => (resolvePick = res)));
  await act(async () => fireEvent.press(screen.getByTestId('privacy-import-scripts')));
  await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());

  expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
  expect(useSession.getState().dataWiped).toBe(false);
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'settings/index', 'settings/privacy']);
  await act(async () => resolvePick(null));
});

// Bug hunt 2026-12-22: an import that finished after the user had left Privacy never told Home or
// the Library, so the imported scripts only appeared after some other change.
it('shows the imported scripts on Home when the import finishes after leaving Privacy', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { r, release } = await startHeldImportFromPrivacy();
  await act(async () => router.dismissTo('/'));
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
  expect(screen.queryByText('From the backup')).toBeNull();
  const before = useSession.getState().scriptsVersion;

  await act(async () => release());

  expect(useSession.getState().scriptsVersion).toBe(before + 1);
  expect(await screen.findByText('From the backup')).toBeTruthy();
});

it('does not reload the lists when the import added nothing', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  const backup = require('../../storage/backup') as typeof import('../../storage/backup');
  mockPick.mockResolvedValueOnce(backup.serializeBackup(await backup.collectBackup(mockRepos as never), Date.UTC(2026, 11, 22)));
  const before = useSession.getState().scriptsVersion;
  await act(async () => fireEvent.press(screen.getByTestId('privacy-import-scripts')));
  await act(async () => {});
  expect(Alert.alert).toHaveBeenLastCalledWith('Everything in this file is already in Camfident.', undefined, [{ text: 'OK' }]);
  expect(useSession.getState().scriptsVersion).toBe(before);
});

// Bug hunt 2026-12-22 (round 51): the import-in-progress flag lived in the Privacy screen, so after
// leaving Privacy during an import and coming back, the new screen did not know about it and Delete
// all ran into the import's write transaction again.
it('keeps Delete all busy and refused when Privacy is opened again while an import is still running', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const s = await mockRepos.scripts.create({ title: 'Mine', body: 'keep me' });
  const { r, release } = await startHeldImportFromPrivacy();
  // Leave Privacy (the import keeps running), then open it again: a new screen instance.
  await act(async () => router.dismissTo('/'));
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'settings/index', 'settings/privacy']);

  expect(screen.getByLabelText('Delete all my data')).toBeDisabled();
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  expect(alertTitles(alert)).not.toContain(t('privacy.deleteAll'));

  await act(async () => release());
  expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
  expect(screen.getByLabelText('Delete all my data')).toBeEnabled();
});

/**
 * Delete all started from Privacy over Home with a take stored, its first row removal held until
 * `release` is called.
 */
async function startDeleteAllHeldAtRecordingRemoval(alert: jest.SpyInstance) {
  await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const remove = mockRepos.recordings.remove.bind(mockRepos.recordings);
  jest.spyOn(mockRepos.recordings, 'remove').mockImplementationOnce(async (...args) => {
    await gate;
    return remove(...args);
  });
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls.at(-1)![2] as { style?: string; onPress?: () => Promise<void> }[];
  let done!: Promise<void>;
  await act(async () => {
    done = buttons.find((b) => b.style === 'destructive')!.onPress!();
  });
  await act(async () => {});
  expect(mockRepos.recordings.remove).toHaveBeenCalled();
  return { release, done };
}

// Bug hunt 2026-12-22 (round 51): "Export my scripts" still ran while Delete all was deleting, so it
// could read and share scripts that were being wiped.
it('does not export scripts while Delete all is running', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await mockRepos.scripts.create({ title: 'Mine', body: 'private words' });
  const backup = require('../../storage/backup') as typeof import('../../storage/backup');
  const collect = jest.spyOn(backup, 'collectBackup');
  mockShare.mockClear();
  const { release, done } = await startDeleteAllHeldAtRecordingRemoval(alert);

  await act(async () => fireEvent.press(screen.getByLabelText('Export my scripts')));
  expect(collect).not.toHaveBeenCalled();
  expect(mockShare).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Export my scripts')).toBeDisabled();

  await act(async () => {
    release();
    await done;
  });
  expect(mockShare).not.toHaveBeenCalled();
});

it('does not share the backup when Delete all started while it was being collected', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await mockRepos.scripts.create({ title: 'Mine', body: 'private words' });
  const backup = require('../../storage/backup') as typeof import('../../storage/backup');
  let releaseCollect!: () => void;
  const collectGate = new Promise<void>((resolve) => (releaseCollect = resolve));
  const realCollect = backup.collectBackup;
  jest.spyOn(backup, 'collectBackup').mockImplementationOnce(async (...args) => {
    const data = await realCollect(...args);
    await collectGate;
    return data;
  });
  mockShare.mockClear();
  await renderRouter(routes(), { initialUrl: '/' });
  await act(async () => router.push('/settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  await act(async () => fireEvent.press(screen.getByLabelText('Export my scripts')));
  expect(backup.collectBackup).toHaveBeenCalled();

  let releaseList!: () => void;
  const listGate = new Promise<void>((resolve) => (releaseList = resolve));
  const list = mockRepos.recordings.list.bind(mockRepos.recordings);
  jest.spyOn(mockRepos.recordings, 'list').mockImplementationOnce(async (...args) => {
    await listGate;
    return list(...args);
  });
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls.at(-1)![2] as { style?: string; onPress?: () => Promise<void> }[];
  let done!: Promise<void>;
  await act(async () => {
    done = buttons.find((b) => b.style === 'destructive')!.onPress!();
  });
  await act(async () => releaseCollect());
  expect(mockShare).not.toHaveBeenCalled();

  await act(async () => {
    releaseList();
    await done;
  });
  expect(mockShare).not.toHaveBeenCalled();
});
