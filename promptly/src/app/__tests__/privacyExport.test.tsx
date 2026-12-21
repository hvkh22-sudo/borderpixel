/**
 * @jest-environment node
 */
/* Settings › Privacy: a failed scripts export shows an alert and is written to the diagnostics log. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { createRepos, OK_BUTTON, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockShare = jest.fn();
const mockLog = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/backupExport', () => ({ shareScriptsBackup: (...a: unknown[]) => mockShare(...a) }));
jest.mock('../../services/diagnosticsLog', () => ({
  diagnosticsLog: { load: () => Promise.resolve(), clear: () => Promise.resolve(), entries: () => [] },
  logDiagnostic: (...a: unknown[]) => mockLog(...a),
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));

beforeEach(async () => {
  mockRepos = await createRepos();
  mockShare.mockReset();
  mockLog.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it('logs backup_export_failed when the backup cannot be written or shared', async () => {
  await mockRepos.scripts.create({ title: 'Mine', body: 'private words' });
  const err = new Error('ENOSPC: no space left on device');
  mockShare.mockRejectedValue(err);
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Export my scripts'));
  await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('Couldn’t export your scripts. Please try again.', undefined, OK_BUTTON));
  expect(mockLog).toHaveBeenCalledWith('export', 'backup_export_failed', err);
});

it('logs nothing when the backup is shared', async () => {
  await mockRepos.scripts.create({ title: 'Mine', body: 'private words' });
  mockShare.mockResolvedValue('shared');
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(screen.getByLabelText('Export my scripts'));
  await waitFor(() => expect(mockShare).toHaveBeenCalled());
  expect(mockLog).not.toHaveBeenCalled();
  expect(Alert.alert).not.toHaveBeenCalled();
});
