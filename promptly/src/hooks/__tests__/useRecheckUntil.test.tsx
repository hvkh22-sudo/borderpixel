import { act, renderHook } from '@testing-library/react-native';

import { RECHECK_LIMIT_MS, RECHECK_MS, recognizerSettled, useRecheckUntil } from '../useRecheckUntil';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** Counts renders of a hook caller whose `isOk` answer the test controls. */
async function setup(initial: boolean) {
  let ok = initial;
  const isOk = jest.fn(() => ok);
  let renders = 0;
  const r = await renderHook(() => {
    renders += 1;
    useRecheckUntil(isOk);
  });
  return { isOk, setOk: (v: boolean) => (ok = v), renders: () => renders, ...r };
}

const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

describe('useRecheckUntil', () => {
  it('does not poll when the answer is already yes', async () => {
    const h = await setup(true);
    const calls = h.isOk.mock.calls.length;
    await advance(RECHECK_MS * 5);
    expect(h.isOk.mock.calls.length).toBe(calls);
    expect(h.renders()).toBe(1);
  });

  it('re-renders once when a no turns into a yes, then stops checking', async () => {
    const h = await setup(false);
    await advance(RECHECK_MS * 2);
    expect(h.renders()).toBe(1);
    h.setOk(true);
    await advance(RECHECK_MS);
    expect(h.renders()).toBe(2);
    const calls = h.isOk.mock.calls.length;
    await advance(RECHECK_MS * 5);
    expect(h.isOk.mock.calls.length).toBe(calls);
    expect(h.renders()).toBe(2);
  });

  it('gives up after RECHECK_LIMIT_MS on a device that keeps saying no', async () => {
    const h = await setup(false);
    await advance(RECHECK_LIMIT_MS);
    const calls = h.isOk.mock.calls.length;
    h.setOk(true);
    await advance(RECHECK_MS * 5);
    expect(h.isOk.mock.calls.length).toBe(calls);
    expect(h.renders()).toBe(1);
  });

  it('stops checking on unmount', async () => {
    const h = await setup(false);
    await h.unmount();
    const calls = h.isOk.mock.calls.length;
    await advance(RECHECK_MS * 3);
    expect(h.isOk.mock.calls.length).toBe(calls);
  });

  it('keeps one timer when the caller passes a new arrow on every render', async () => {
    let ok = false;
    let renders = 0;
    const r = await renderHook(() => {
      renders += 1;
      useRecheckUntil(() => ok);
    });
    // Re-render faster than RECHECK_MS (Take re-renders during playback): the check still fires.
    for (let i = 0; i < 4; i++) {
      await advance(RECHECK_MS / 2);
      await r.rerender({});
    }
    ok = true;
    await advance(RECHECK_MS);
    const settledAt = renders;
    await advance(RECHECK_MS * 3);
    expect(renders).toBe(settledAt);
    expect(settledAt).toBe(6); // first render, 4 rerenders, one re-render on yes
  });
});

describe('recognizerSettled', () => {
  it('only a missing recognizer is worth checking again', () => {
    expect(recognizerSettled({ ok: true })).toBe(true);
    expect(recognizerSettled({ ok: false, reason: 'no_recognizer' })).toBe(false);
    expect(recognizerSettled({ ok: false, reason: 'flag_off' })).toBe(true);
    expect(recognizerSettled({ ok: false, reason: 'os_too_old' })).toBe(true);
    expect(recognizerSettled({ ok: false, reason: 'native_module_missing' })).toBe(true);
    expect(recognizerSettled({ ok: false, reason: 'no_on_device_recognizer' })).toBe(true);
  });
});
