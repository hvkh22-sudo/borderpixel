/*
 * "Delete all my data" pressed while launch orphan recovery is still running: recovery must not
 * insert a take (for a file Delete all removed) after the wipe, and Home must not offer it as
 * recovered. Delete all waits for the run in flight, then removes what it registered.
 */
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Stack } from 'expo-router';
import { Alert } from 'react-native';

import { recoverOrphanRecordings, type OrphanRecoveryDeps } from '../../features/recording/orphanRecovery';
import { useSession } from '../../state/session';
import { ThemeProvider } from '../../theme/ThemeProvider';
import Privacy from '../settings/privacy';

type Row = { id: string; fileName: string };

const mockDisk = new Set<string>();
const mockRows: Row[] = [];
const mockRepos = {
  recordings: {
    list: jest.fn(async () => [...mockRows]),
    remove: jest.fn(async (id: string) => {
      const i = mockRows.findIndex((r) => r.id === id);
      if (i >= 0) mockRows.splice(i, 1);
    }),
  },
  scripts: { list: jest.fn(async () => []), remove: jest.fn(async () => {}), purgeDeleted: jest.fn(async () => {}) },
  folders: { clearAll: jest.fn(async () => {}) },
  kv: { clearAllExcept: jest.fn(async () => {}), get: jest.fn(async (_k: string, d: unknown) => d), set: jest.fn(async () => {}) },
  compact: jest.fn(async () => {}),
};
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  wipeLocalFiles: () => {
    mockDisk.clear();
    return 0;
  },
  deleteRecordingFile: (name: string) => mockDisk.delete(name),
}));
jest.mock('../../services/purchases', () => ({ purchasesAvailable: () => false, appUserId: async () => null }));
jest.mock('../../services/diagnosticsLog', () => ({
  logDiagnostic: () => {},
  diagnosticsLog: { clear: async () => {} },
}));

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

const routes = { _layout: Layout, index: () => null, 'settings/privacy': Privacy };

/** Lets pending promise callbacks run (the router's test renderer installs fake timers). */
async function flush() {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

it('waits for orphan recovery in flight and leaves no take row or recovered card behind', async () => {
  mockDisk.add('take_orphan.mp4');
  useSession.setState({ recoveredTakeIds: [], dataWiped: false });
  let finishInfo!: () => void;
  let infoStarted = false;
  const deps: OrphanRecoveryDeps = {
    knownFileNames: async () => new Set(mockRows.map((r) => r.fileName)),
    findOrphans: (known) => [...mockDisk].filter((n) => !known.has(n)).map((name) => ({ name, uri: `file:///docs/recordings/${name}` })),
    videoInfo: () =>
      new Promise((resolve) => {
        infoStarted = true;
        finishInfo = () => resolve({ durationMs: 1000, width: 1080, height: 1920 });
      }),
    fileExists: (uri) => mockDisk.has(uri.split('/').pop() ?? ''),
    fileTime: () => null,
    add: async (rec) => {
      const row = { id: `id_${rec.fileName}`, fileName: rec.fileName };
      mockRows.push(row);
      return { id: row.id, status: rec.status, scriptId: rec.scriptId };
    },
  };
  // What useBootstrap does after first paint: run recovery, then publish the ids unless data was wiped.
  const recovery = recoverOrphanRecordings(deps).then((ids) => {
    if (ids.length > 0 && !useSession.getState().dataWiped) useSession.getState().setRecoveredTakes(ids);
  });
  await flush();
  expect(infoStarted).toBe(true);

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderRouter(routes, { initialUrl: '/settings/privacy' });
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls[alert.mock.calls.length - 1]![2] as { style?: string; onPress?: () => Promise<void> }[];
  await act(async () => {
    const deleting = buttons.find((b) => b.style === 'destructive')!.onPress!();
    // Recovery is still reading the file's metadata while Delete all runs.
    await flush();
    finishInfo();
    await deleting;
    await recovery;
  });

  expect(alert).toHaveBeenLastCalledWith('All data deleted', undefined, [{ text: 'OK' }]);
  expect(mockRows).toEqual([]);
  expect(mockDisk.size).toBe(0);
  expect(useSession.getState().recoveredTakeIds).toEqual([]);
  alert.mockRestore();
});
