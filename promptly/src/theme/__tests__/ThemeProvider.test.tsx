/* Native UI (keyboard, Alert.alert, Android dialogs, native sheets) follows the in-app Appearance setting,
   not the phone's system mode: ThemeProvider pushes the preference to Appearance.setColorScheme. */
import { act, render, screen } from '@testing-library/react-native';
import { Appearance, Text } from 'react-native';

import { useSettings } from '../../state/settings';
import { ThemeProvider, useTheme } from '../ThemeProvider';

// The real phone mode, as the native Appearance module reports it once no override is set.
const mockNative = { system: 'light' as 'light' | 'dark' };
jest.mock('react-native/Libraries/Utilities/NativeAppearance', () => ({
  __esModule: true,
  default: {
    getColorScheme: () => mockNative.system,
    setColorScheme: jest.fn(),
    addListener: jest.fn(),
    removeListeners: jest.fn(),
  },
}));
// The preset stubs useColorScheme to 'light'; use the real hook so overrides and resets flow through it.
jest.unmock('react-native/Libraries/Utilities/useColorScheme');

function Probe() {
  const { dark } = useTheme();
  return <Text testID="scheme">{dark ? 'dark' : 'light'}</Text>;
}

let setColorScheme: jest.SpyInstance;

beforeEach(() => {
  mockNative.system = 'light';
  useSettings.getState().reset();
  setColorScheme = jest.spyOn(Appearance, 'setColorScheme');
});

afterEach(() => setColorScheme.mockRestore());

async function mount() {
  await render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
}

describe('ThemeProvider native appearance', () => {
  it('forces the native scheme to the chosen appearance and re-applies it on every change', async () => {
    await act(() => useSettings.getState().set({ appearance: 'dark' }));
    await mount();
    expect(setColorScheme).toHaveBeenLastCalledWith('dark');
    expect(screen.getByTestId('scheme').props.children).toBe('dark');

    await act(() => useSettings.getState().set({ appearance: 'light' }));
    expect(setColorScheme).toHaveBeenLastCalledWith('light');
    expect(screen.getByTestId('scheme').props.children).toBe('light');

    await act(() => useSettings.getState().set({ appearance: 'system' }));
    expect(setColorScheme).toHaveBeenLastCalledWith('auto');
  });

  it('follows the real phone mode again after an override is lifted', async () => {
    mockNative.system = 'light';
    await act(() => useSettings.getState().set({ appearance: 'dark' }));
    await mount();
    expect(screen.getByTestId('scheme').props.children).toBe('dark');

    await act(() => useSettings.getState().set({ appearance: 'system' }));
    expect(setColorScheme).toHaveBeenLastCalledWith('auto');
    // The phone is light: the stale 'dark' override must not linger in the JS theme.
    expect(screen.getByTestId('scheme').props.children).toBe('light');
  });

  it('applies the saved appearance at hydrate and does not repeat it while it is unchanged', async () => {
    await mount();
    expect(setColorScheme).toHaveBeenLastCalledWith('auto');
    setColorScheme.mockClear();

    await act(() => useSettings.getState().hydrate({ appearance: 'dark' }));
    expect(setColorScheme).toHaveBeenCalledTimes(1);
    expect(setColorScheme).toHaveBeenCalledWith('dark');

    await act(() => useSettings.getState().set({ remoteEnabled: false }));
    expect(setColorScheme).toHaveBeenCalledTimes(1);
  });
});
