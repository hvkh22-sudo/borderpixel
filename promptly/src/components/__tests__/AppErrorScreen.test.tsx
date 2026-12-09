import { fireEvent, render, screen } from '@testing-library/react-native';

import { AppErrorScreen } from '../AppErrorScreen';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a) } }));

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
