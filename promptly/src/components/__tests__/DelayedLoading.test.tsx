import { act, render, screen } from '@testing-library/react-native';

import { DelayedLoading, LOADING_DELAY_MS } from '../DelayedLoading';

describe('DelayedLoading', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows nothing for a quick read, then an announced spinner', async () => {
    await render(<DelayedLoading />);
    expect(screen.queryByTestId('loading')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(LOADING_DELAY_MS - 1);
    });
    expect(screen.queryByTestId('loading')).toBeNull();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByTestId('loading').props.accessibilityLabel).toBe('Loading…');
  });

  it('cancels its timer when the data arrives first', async () => {
    const setSpy = jest.spyOn(global, 'setTimeout');
    const clearSpy = jest.spyOn(global, 'clearTimeout');
    const { unmount } = await render(<DelayedLoading />);
    const call = setSpy.mock.calls.findIndex(([, ms]) => ms === LOADING_DELAY_MS);
    expect(call).toBeGreaterThanOrEqual(0);
    const timer = setSpy.mock.results[call]!.value;
    await unmount();
    expect(clearSpy).toHaveBeenCalledWith(timer);
  });
});
