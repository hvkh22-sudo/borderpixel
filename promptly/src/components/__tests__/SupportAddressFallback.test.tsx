/* The support-address fallback (no mail app): its message is announced for VoiceOver, which ignores live regions. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { SupportAddressFallback } from '../SupportAddressFallback';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));

const FALLBACK = 'No mail app could open it. Write to us at this address:';

let said: jest.SpyInstance;
let os: typeof Platform.OS;
beforeEach(() => {
  os = Platform.OS;
  Platform.OS = 'ios';
  said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  Platform.OS = os;
  said.mockRestore();
});

describe('SupportAddressFallback', () => {
  it('announces its message once when it appears', async () => {
    const r = await render(<SupportAddressFallback address="help@example.com" testIDPrefix="help" />);
    await waitFor(() => expect(said).toHaveBeenCalledWith(FALLBACK));
    await r.rerender(<SupportAddressFallback address="help@example.com" testIDPrefix="help" />);
    expect(said.mock.calls.filter(([m]) => m === FALLBACK)).toHaveLength(1);
  });

  it('still announces the copy notice after it', async () => {
    await render(<SupportAddressFallback address="help@example.com" testIDPrefix="help" />);
    await fireEvent.press(screen.getByTestId('help-copy-address'));
    await waitFor(() => expect(said).toHaveBeenCalledWith('Address copied.'));
  });
});
