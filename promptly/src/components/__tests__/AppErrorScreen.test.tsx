import { fireEvent, render, screen } from '@testing-library/react-native';

import { useSettings } from '../../state/settings';
import { AppErrorScreen } from '../AppErrorScreen';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a) } }));
const mockLog = jest.fn();
const mockInstall = jest.fn(() => () => {});
jest.mock('../../services/diagnosticsLog', () => ({
  logDiagnostic: (...a: unknown[]) => mockLog(...a),
  installGlobalErrorHandler: () => mockInstall(),
}));
// A host stand-in that exposes the style each mounted StatusBar asks for (as in record.test.tsx).
jest.mock('expo-status-bar', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return { StatusBar: (props: { style?: string }) => React.createElement(View, { testID: 'status-bar', barStyle: props.style } as object) };
});

describe('AppErrorScreen: status bar', () => {
  // The root layout's status bar can be gone with the crashed tree, so the error screen sets its own:
  // on Android the icons otherwise stayed white on the light background.
  const barStyles = () => screen.queryAllByTestId('status-bar').map((n) => n.props.barStyle as string | undefined);
  afterEach(() => useSettings.getState().set({ appearance: 'system' }));

  it('asks for dark icons in Light appearance', async () => {
    useSettings.getState().set({ appearance: 'light' });
    await render(<AppErrorScreen onRetry={jest.fn()} />);
    expect(barStyles()).toEqual(['dark']);
  });

  it('asks for light icons in Dark appearance', async () => {
    useSettings.getState().set({ appearance: 'dark' });
    await render(<AppErrorScreen onRetry={jest.fn()} />);
    expect(barStyles()).toEqual(['light']);
  });
});

describe('AppErrorScreen', () => {
  beforeEach(() => mockReplace.mockReset());

  it('says what happened and that saved work is safe, as an announced header', async () => {
    await render(<AppErrorScreen onRetry={jest.fn()} />);
    expect(screen.getByRole('header', { name: 'Something went wrong' })).toBeTruthy();
    expect(screen.getByText('This screen stopped working. Your saved scripts and takes are safe.')).toBeTruthy();
  });

  it('retries the failed screen', async () => {
    const onRetry = jest.fn();
    await render(<AppErrorScreen onRetry={onRetry} />);
    await fireEvent.press(screen.getByTestId('app-error-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('goes home and re-renders', async () => {
    const onRetry = jest.fn();
    await render(<AppErrorScreen onRetry={onRetry} />);
    await fireEvent.press(screen.getByTestId('app-error-home'));
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('still retries when there is no navigator to go home with', async () => {
    mockReplace.mockImplementation(() => {
      throw new Error('no navigator');
    });
    const onRetry = jest.fn();
    await render(<AppErrorScreen onRetry={onRetry} />);
    await fireEvent.press(screen.getByTestId('app-error-home'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('root ErrorBoundary', () => {
  it('is exported by the root layout and shows the error screen with a working retry', async () => {
    const { ErrorBoundary } = require('../../app/_layout');
    const retry = jest.fn(async () => {});
    await render(<ErrorBoundary error={new Error('secret script text')} retry={retry} />);
    expect(screen.getByTestId('app-error')).toBeTruthy();
    // The error message can contain script text: it is never shown.
    expect(screen.queryByText(/secret script text/)).toBeNull();
    await fireEvent.press(screen.getByTestId('app-error-retry'));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('root ErrorBoundary diagnostics (B35)', () => {
  beforeEach(() => mockLog.mockReset());

  it('records the render crash in the local log once per error', async () => {
    const { ErrorBoundary } = require('../../app/_layout');
    const error = new Error('secret script text');
    const retry = jest.fn(async () => {});
    const r = await render(<ErrorBoundary error={error} retry={retry} />);
    await r.rerender(<ErrorBoundary error={error} retry={retry} />);
    expect(mockLog.mock.calls).toEqual([['render', 'render_error', error]]);
  });
});

it('the root layout installs the global JS error handler when it loads', () => {
  require('../../app/_layout');
  expect(mockInstall).toHaveBeenCalled();
});
