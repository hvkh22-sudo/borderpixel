/**
 * @jest-environment node
 */
/* Settings › Privacy: import a scripts backup through the document picker. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { BackupError, collectBackup, serializeBackup } from '../../storage/backup';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPick = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/backupImport', () => ({ pickBackupText: () => mockPick() }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `imp${++n}` };
});
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));

beforeEach(async () => {
  mockRepos = await createRepos();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

it('imports scripts from another device without overwriting', async () => {
  const source = await createRepos();
  await source.scripts.create({ title: 'From phone A', body: 'hello' });
  mockPick.mockResolvedValue(serializeBackup(await collectBackup(source as never), Date.UTC(2026, 9, 20)));
  await mockRepos.scripts.create({ title: 'Local', body: 'keep me' });

  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Import finished. Scripts: 1 · Folders: 0'));
  expect((await mockRepos.scripts.list()).map((s) => s.title).sort()).toEqual(['From phone A', 'Local']);
});

it('rejects files that are not backups', async () => {
  mockPick.mockResolvedValue('{"hello": 1}');
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('This file isn’t a Promptly scripts backup.'));
});

it('says the file is too large instead of "not a backup" when the picker refuses it', async () => {
  mockPick.mockRejectedValue(new BackupError('too_large', '999999999'));
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('This file is too large to be a Promptly scripts backup.'));
});

it('restores a script that was deleted after the backup was made', async () => {
  const s = await mockRepos.scripts.create({ title: 'Oops', body: 'deleted by mistake' });
  mockPick.mockResolvedValue(serializeBackup(await collectBackup(mockRepos as never), Date.UTC(2026, 9, 20)));
  await mockRepos.scripts.remove(s.id);

  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Import finished. Scripts: 1 · Folders: 0'));
  expect((await mockRepos.scripts.get(s.id))?.body).toBe('deleted by mistake');
});

// Bug hunt 2026-12-20: a second tap while the picker was opening started another pick, which the
// picker refuses ("Different document picking in progress"), and showed a generic error.
it('ignores a second tap while the picker is open', async () => {
  let resolvePick: (v: string | null) => void = () => {};
  mockPick.mockReset();
  mockPick.mockImplementation(() => new Promise((r) => (resolvePick = r)));
  (Alert.alert as jest.Mock).mockClear();
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  expect(mockPick).toHaveBeenCalledTimes(1);
  resolvePick(null);
  await waitFor(() => expect(mockPick).toHaveBeenCalledTimes(1));
  expect(Alert.alert).not.toHaveBeenCalled();
  // Usable again once the first pick ended.
  mockPick.mockResolvedValue(null);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(mockPick).toHaveBeenCalledTimes(2));
});
