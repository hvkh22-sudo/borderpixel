import { act, renderHook } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { SINGLE_FLIGHT_HOLD_MS, useSingleFlight } from '../useSingleFlight';

/** notify() passes a localized OK button; without it Android shows its English default. */
const OK_BUTTON = [{ text: 'OK' }];

const mockLog = jest.fn();
jest.mock('../../services/diagnosticsLog', () => ({ logDiagnostic: (...a: unknown[]) => mockLog(...a) }));

jest.useFakeTimers();

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

it('runs a double tap once, and again after the hold', async () => {
  const { result } = await renderHook(() => useSingleFlight());
  const action = jest.fn(async () => {});
  const press = result.current(action);
  press();
  press();
  await flush();
  expect(action).toHaveBeenCalledTimes(1);
  await act(async () => jest.advanceTimersByTime(SINGLE_FLIGHT_HOLD_MS));
  press();
  await flush();
  expect(action).toHaveBeenCalledTimes(2);
});

it('blocks other actions of the same screen while one is running', async () => {
  const { result } = await renderHook(() => useSingleFlight());
  let finish!: () => void;
  const slow = jest.fn(() => new Promise<void>((r) => (finish = r)));
  const other = jest.fn();
  result.current(slow)();
  await flush();
  result.current(other)();
  await flush();
  expect(other).not.toHaveBeenCalled();
  finish();
  await flush();
  await act(async () => jest.advanceTimersByTime(SINGLE_FLIGHT_HOLD_MS));
  result.current(other)();
  await flush();
  expect(other).toHaveBeenCalledTimes(1);
});

it('reports a failure instead of failing silently, and frees the screen', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const { result } = await renderHook(() => useSingleFlight());
  result.current(async () => {
    throw new Error('disk full');
  })();
  await flush();
  expect(alert).toHaveBeenCalledWith('Something went wrong. Please try again.', undefined, OK_BUTTON);
  await act(async () => jest.advanceTimersByTime(SINGLE_FLIGHT_HOLD_MS));
  const next = jest.fn();
  result.current(next)();
  await flush();
  expect(next).toHaveBeenCalled();
});

it('logs a failure under the action code it was given, or a generic code', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockLog.mockReset();
  const { result } = await renderHook(() => useSingleFlight());
  const err = new Error('disk full');
  result.current(async () => {
    throw err;
  }, 'create_script')();
  await flush();
  await act(async () => jest.advanceTimersByTime(SINGLE_FLIGHT_HOLD_MS));
  result.current(() => {
    throw err;
  })();
  await flush();
  expect(mockLog.mock.calls).toEqual([
    ['storage', 'create_script', err],
    ['storage', 'action_failed', err],
  ]);
});
