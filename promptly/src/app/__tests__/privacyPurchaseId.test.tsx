/**
 * @jest-environment node
 */
/* Settings › Privacy: the anonymous purchase ID a user quotes when asking support for deletion. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';

import { renderScreen } from './testUtils';

const mockAvailable = jest.fn(() => true);
const mockAppUserId = jest.fn((): Promise<string | null> => Promise.resolve('$RCAnonymousID:abc123'));

jest.mock('../../services/purchases', () => ({
  purchasesAvailable: () => mockAvailable(),
  appUserId: () => mockAppUserId(),
}));
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(() => Promise.resolve('')),
  setStringAsync: jest.fn(() => Promise.resolve(true)),
}));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));

beforeEach(() => {
  mockAvailable.mockReturnValue(true);
  mockAppUserId.mockClear().mockResolvedValue('$RCAnonymousID:abc123');
  (Clipboard.setStringAsync as jest.Mock).mockClear();
});

it('shows the anonymous purchase ID and copies it', async () => {
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  expect(await screen.findByText('$RCAnonymousID:abc123')).toBeTruthy();
  expect(screen.getByText('Tap to copy. To ask us to delete data linked to this ID, e-mail support and include it.')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText('Anonymous purchase ID'));
  await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith('$RCAnonymousID:abc123'));
  expect(await screen.findByText('Purchase ID copied.')).toBeTruthy();
});

it('says so when the copy fails', async () => {
  (Clipboard.setStringAsync as jest.Mock).mockRejectedValueOnce(new Error('denied'));
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await fireEvent.press(await screen.findByLabelText('Anonymous purchase ID'));
  expect(await screen.findByText('Couldn’t copy the purchase ID.')).toBeTruthy();
});

it('hides the row when purchases are unavailable', async () => {
  mockAvailable.mockReturnValue(false);
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await screen.findByText('Delete all my data');
  expect(screen.queryByLabelText('Anonymous purchase ID')).toBeNull();
  expect(mockAppUserId).not.toHaveBeenCalled();
});

it('hides the row when there is no ID', async () => {
  mockAppUserId.mockResolvedValue(null);
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await waitFor(() => expect(mockAppUserId).toHaveBeenCalled());
  expect(screen.queryByLabelText('Anonymous purchase ID')).toBeNull();
});
