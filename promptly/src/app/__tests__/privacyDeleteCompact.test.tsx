/*
 * "Delete all my data" compacts promptly.db after the deletes (so deleted text does not stay in
 * freed pages or old WAL frames), and a failed compaction does not fail or block the deletion.
 */
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Stack } from 'expo-router';
import { Alert } from 'react-native';

import { ThemeProvider } from '../../theme/ThemeProvider';
import Privacy from '../settings/privacy';

/** notify() passes a localized OK button; without it Android shows its English default. */
const OK_BUTTON = [{ text: 'OK' }];

const mockRepos = {
  recordings: { list: jest.fn(async () => [{ id: 'r1', fileName: 'take.mp4' }]), remove: jest.fn(async () => {}) },
  scripts: { list: jest.fn(async () => [{ id: 's1' }]), remove: jest.fn(async () => {}), purgeDeleted: jest.fn(async () => {}) },
  folders: { clearAll: jest.fn(async () => {}) },
  kv: { clearAllExcept: jest.fn(async () => {}), get: jest.fn(async (_k: string, d: unknown) => d), set: jest.fn(async () => {}) },
  compact: jest.fn(async () => {}),
};
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({ wipeLocalFiles: () => 0, deleteRecordingFile: jest.fn() }));
jest.mock('../../services/purchases', () => ({ purchasesAvailable: () => false, appUserId: async () => null }));
const mockLog = jest.fn();
jest.mock('../../services/diagnosticsLog', () => ({
  logDiagnostic: (...a: unknown[]) => mockLog(...a),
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

async function deleteEverything(alert: jest.SpyInstance) {
  await renderRouter(routes, { initialUrl: '/settings/privacy' });
  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls[alert.mock.calls.length - 1]![2] as { style?: string; onPress?: () => Promise<void> }[];
  await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRepos.compact.mockImplementation(async () => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('compacts the database once, after every delete', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await deleteEverything(alert);
  expect(mockRepos.compact).toHaveBeenCalledTimes(1);
  const compactAt = mockRepos.compact.mock.invocationCallOrder[0]!;
  for (const fn of [mockRepos.recordings.remove, mockRepos.scripts.remove, mockRepos.scripts.purgeDeleted, mockRepos.folders.clearAll, mockRepos.kv.clearAllExcept]) {
    expect(fn).toHaveBeenCalled();
    expect(Math.max(...fn.mock.invocationCallOrder)).toBeLessThan(compactAt);
  }
  expect(alert).toHaveBeenLastCalledWith('All data deleted', undefined, OK_BUTTON);
});

it('still completes the deletion when compaction fails, and logs only a code', async () => {
  mockRepos.compact.mockRejectedValue(new Error('database is locked'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await deleteEverything(alert);
  expect(mockRepos.compact).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenLastCalledWith('All data deleted', undefined, OK_BUTTON);
  expect(alert).not.toHaveBeenCalledWith('Something went wrong. Please try again.', undefined, OK_BUTTON);
  expect(mockLog).toHaveBeenCalledWith('storage', 'db_compact_failed', expect.any(Error));
  expect(mockLog).not.toHaveBeenCalledWith('storage', 'delete_all_failed', expect.anything());
  expect(screen.queryByLabelText('Delete all my data')).toBeNull();
});
