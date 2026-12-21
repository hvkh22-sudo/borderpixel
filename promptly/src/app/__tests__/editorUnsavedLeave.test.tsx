/**
 * @jest-environment node
 */
/*
 * Script editor: while saves keep failing (e.g. SQLITE_FULL on a full phone), leaving the screen is
 * held with Try again / Discard / Cancel. Before this, Back ran one more save on blur and unmount;
 * when it failed (or was still running) no retry was armed any more and the edit was dropped silently.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import { useSession } from '../../state/session';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
});

afterEach(() => {
  jest.restoreAllMocks();
  useSession.getState().clearDataWiped();
});

const Editor = () => {
  const Screen = require('../scripts/[id]').default;
  return <Screen />;
};
const stats = () => {
  const node = screen.getByTestId('editor-stats');
  const flat = (c: unknown): string => (Array.isArray(c) ? c.map(flat).join('') : String(c ?? ''));
  return flat(node.props.children);
};
type Prevent = (o: { data: { action: unknown }; repeat: () => void }) => void;
const preventRemove = () => jest.mocked(require('expo-router/react-navigation').usePreventRemove);
const blocking = (): boolean | undefined => preventRemove().mock.calls.at(-1)?.[0];
/** Simulates Back while removal is prevented: calls the screen's latest callback, as the navigator does. */
const tryToLeave = () => {
  const repeat = jest.fn();
  const callback = preventRemove().mock.calls.at(-1)?.[1] as Prevent | undefined;
  callback?.({ data: { action: { type: 'GO_BACK' } }, repeat });
  return repeat;
};
const pressButton = (alert: jest.SpyInstance, label: string) => {
  const buttons = (alert.mock.calls.at(-1)?.[2] ?? []) as AlertButton[];
  const button = buttons.find((b) => b.text === label);
  if (!button) throw new Error(`no "${label}" button in ${JSON.stringify(buttons.map((b) => b.text))}`);
  button.onPress?.();
};

async function openFailing() {
  const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
  mockParams.id = s.id;
  await renderScreen(<Editor />);
  const input = await screen.findByDisplayValue('Hello there');
  return { s, input };
}

describe('Editor: leaving while the text is not saved', () => {
  it('does not hold Back while saves succeed', async () => {
    const { input } = await openFailing();
    expect(blocking()).toBe(false);
    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/· Saved$/));
    expect(blocking()).toBe(false);
  });

  it('holds Back after a failed save and offers Try again, which stores the text and then leaves', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { s, input } = await openFailing();
    const update = jest.spyOn(mockRepos.scripts, 'update').mockRejectedValue(new Error('SQLITE_FULL'));

    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    expect(blocking()).toBe(true);

    const repeat = tryToLeave();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('Latest changes not saved');
    expect(((alert.mock.calls[0]?.[2] ?? []) as AlertButton[]).map((b) => b.text)).toEqual(['Cancel', 'Discard', 'Try again']);
    expect(repeat).not.toHaveBeenCalled();

    // Storage has room again.
    update.mockRestore();
    pressButton(alert, 'Try again');
    await waitFor(() => expect(repeat).toHaveBeenCalledTimes(1));
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there, creators');
  });

  it('stays (and keeps saying "Not saved") when Try again fails too', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { s, input } = await openFailing();
    const update = jest.spyOn(mockRepos.scripts, 'update').mockRejectedValue(new Error('SQLITE_FULL'));

    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    const calls = update.mock.calls.length;
    const repeat = tryToLeave();
    pressButton(alert, 'Try again');
    await waitFor(() => expect(update.mock.calls.length).toBe(calls + 1));
    await new Promise((r) => setImmediate(r));
    expect(repeat).not.toHaveBeenCalled();
    expect(stats()).toMatch(/Not saved, retrying…/);
    expect(blocking()).toBe(true);
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there');
  });

  it('waits for a save still running when Back is pressed, then saves the edit and leaves', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { s, input } = await openFailing();
    let failRunning!: (e: Error) => void;
    const real = mockRepos.scripts.update.bind(mockRepos.scripts);
    const update = jest
      .spyOn(mockRepos.scripts, 'update')
      .mockRejectedValueOnce(new Error('SQLITE_FULL'))
      .mockImplementationOnce(() => new Promise((_, reject) => (failRunning = reject)))
      .mockImplementation(real);

    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    // The next edit's save is still running (nothing is dirty any more) when Back is pressed.
    await fireEvent.changeText(input, 'Hello there, creators!');
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(blocking()).toBe(true);

    const repeat = tryToLeave();
    pressButton(alert, 'Try again');
    await new Promise((r) => setImmediate(r));
    expect(repeat).not.toHaveBeenCalled();
    failRunning(new Error('SQLITE_FULL'));
    await waitFor(() => expect(repeat).toHaveBeenCalledTimes(1));
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there, creators!');
  });

  it('leaves without another save on Discard', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { s, input } = await openFailing();
    const update = jest.spyOn(mockRepos.scripts, 'update').mockRejectedValue(new Error('SQLITE_FULL'));

    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    const calls = update.mock.calls.length;
    const repeat = tryToLeave();
    pressButton(alert, 'Discard');
    expect(repeat).toHaveBeenCalledTimes(1);
    screen.unmount();
    await new Promise((r) => setImmediate(r));
    expect(update.mock.calls.length).toBe(calls);
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there');
  });
  // Review follow-up: Discard pressed while a save was still running. When that save failed, its
  // catch marked the discarded edit dirty again, and the unmount save then stored it after all.
  it('does not store the discarded text when a save still running at Discard fails afterwards', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { s, input } = await openFailing();
    let failRunning!: (e: Error) => void;
    const real = mockRepos.scripts.update.bind(mockRepos.scripts);
    const update = jest
      .spyOn(mockRepos.scripts, 'update')
      .mockRejectedValueOnce(new Error('SQLITE_FULL'))
      .mockImplementationOnce(() => new Promise((_, reject) => (failRunning = reject)))
      .mockImplementation(real);

    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    await fireEvent.changeText(input, 'Hello there, creators!');
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));

    const repeat = tryToLeave();
    pressButton(alert, 'Discard');
    expect(repeat).toHaveBeenCalledTimes(1);
    failRunning(new Error('SQLITE_FULL'));
    await new Promise((r) => setImmediate(r));
    screen.unmount();
    await new Promise((r) => setImmediate(r));
    expect(update).toHaveBeenCalledTimes(2);
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('Hello there');
  });

  // Delete all returns to Home over this editor: the script was just deleted, so leaving is not
  // held and nothing is written on the way out (Home clears the flag, then Back asks again).
  it('lets Delete all leave without asking or saving, and asks again once the flag is cleared', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { input } = await openFailing();
    const update = jest.spyOn(mockRepos.scripts, 'update').mockRejectedValue(new Error('SQLITE_FULL'));
    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    expect(blocking()).toBe(true);

    useSession.getState().markDataWiped();
    const calls = update.mock.calls.length;
    const repeat = tryToLeave();
    expect(alert).not.toHaveBeenCalled();
    expect(repeat).toHaveBeenCalledTimes(1);
    screen.unmount();
    await new Promise((r) => setImmediate(r));
    expect(update.mock.calls.length).toBe(calls);
  });

  it('still asks when the flag was cleared again (Home focused after Delete all)', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { input } = await openFailing();
    jest.spyOn(mockRepos.scripts, 'update').mockRejectedValue(new Error('SQLITE_FULL'));
    await fireEvent.changeText(input, 'Hello there, creators');
    await waitFor(() => expect(stats()).toMatch(/Not saved, retrying…/));
    useSession.getState().markDataWiped();
    useSession.getState().clearDataWiped();
    const repeat = tryToLeave();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('Latest changes not saved');
    expect(repeat).not.toHaveBeenCalled();
  });
});
