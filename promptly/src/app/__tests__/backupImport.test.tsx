/**
 * @jest-environment node
 */
/* Settings › Privacy: import a scripts backup through the document picker. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { BackupError, collectBackup, serializeBackup } from '../../storage/backup';
import { createRepos, OK_BUTTON, renderScreen } from './testUtils';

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
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Import finished. Scripts: 1 · Folders: 0', undefined, OK_BUTTON));
  expect((await mockRepos.scripts.list()).map((s) => s.title).sort()).toEqual(['From phone A', 'Local']);
});

it('rejects files that are not backups', async () => {
  mockPick.mockResolvedValue('{"hello": 1}');
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('This file isn’t a Camfident scripts backup.', undefined, OK_BUTTON));
});

it('says the file is too large instead of "not a backup" when the picker refuses it', async () => {
  mockPick.mockRejectedValue(new BackupError('too_large', '999999999'));
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('This file is too large to be a Camfident scripts backup.', undefined, OK_BUTTON));
});

it('restores a script that was deleted after the backup was made', async () => {
  const s = await mockRepos.scripts.create({ title: 'Oops', body: 'deleted by mistake' });
  mockPick.mockResolvedValue(serializeBackup(await collectBackup(mockRepos as never), Date.UTC(2026, 9, 20)));
  await mockRepos.scripts.remove(s.id);

  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Import scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Import finished. Scripts: 1 · Folders: 0', undefined, OK_BUTTON));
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

// Bug hunt 2026-12-21: versions written for scripts that were already present (skipped as
// identical) were not counted, so the alert said nothing was imported although versions were added.
describe('import result message', () => {
  const backup = require('../../storage/backup') as typeof import('../../storage/backup');
  const result = (r: Partial<import('../../storage/backup').ImportResult>) => ({
    scriptsAdded: 0,
    foldersAdded: 0,
    versionsAdded: 0,
    skippedScripts: 0,
    ...r,
  });
  const runImport = async () => {
    mockPick.mockResolvedValue('{}');
    (Alert.alert as jest.Mock).mockClear();
    const Privacy = require('../settings/privacy').default;
    await renderScreen(<Privacy />);
    await fireEvent.press(screen.getByLabelText('Import scripts'));
  };
  afterEach(() => jest.restoreAllMocks());

  it('says saved versions were added when only versions were imported', async () => {
    jest.spyOn(backup, 'importBackup').mockResolvedValue(result({ versionsAdded: 3, skippedScripts: 2 }));
    await runImport();
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith('Import finished. Added 3 saved versions to scripts you already had.', undefined, OK_BUTTON),
    );
  });

  it('uses the singular form for one added version', async () => {
    jest.spyOn(backup, 'importBackup').mockResolvedValue(result({ versionsAdded: 1, skippedScripts: 1 }));
    await runImport();
    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith('Import finished. Added 1 saved version to a script you already had.', undefined, OK_BUTTON),
    );
  });

  it('says nothing was new only when no scripts, folders or versions were added', async () => {
    jest.spyOn(backup, 'importBackup').mockResolvedValue(result({ skippedScripts: 2 }));
    await runImport();
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Everything in this file is already in Camfident.', undefined, OK_BUTTON));
  });

  it('keeps the scripts and folders summary when scripts were added', async () => {
    jest.spyOn(backup, 'importBackup').mockResolvedValue(result({ scriptsAdded: 2, foldersAdded: 1, versionsAdded: 4 }));
    await runImport();
    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Import finished. Scripts: 2 · Folders: 1', undefined, OK_BUTTON));
  });
});
