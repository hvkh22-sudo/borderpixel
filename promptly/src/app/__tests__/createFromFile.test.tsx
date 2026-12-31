/**
 * @jest-environment node
 */
/* New video › Import a text file: the picked file becomes a script; bad files get a message. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Linking, Platform } from 'react-native';

import { importTextFile } from '../../features/scripts/textImport';
import { SINGLE_FLIGHT_HOLD_MS } from '../../hooks/useSingleFlight';
import { setAnalyticsSink, type AnalyticsEvent } from '../../services/analytics';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPick = jest.fn();
const mockReplace = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/scriptFileImport', () => ({ pickScriptFile: () => mockPick() }));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => ''), hasStringAsync: jest.fn(async () => false) }));
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() } }));

const utf8 = (s: string) => new TextEncoder().encode(s);
let events: AnalyticsEvent[] = [];

beforeEach(async () => {
  mockRepos = await createRepos();
  mockPick.mockReset();
  mockReplace.mockReset();
  events = [];
  setAnalyticsSink((e) => events.push(e));
});

async function openCreate() {
  const Create = require('../create').default;
  await renderScreen(<Create />);
}

it('creates a script from the file, titled after the file, and opens it', async () => {
  mockPick.mockResolvedValue(importTextFile(utf8('# Hook\nStop scrolling.\r\nHere is why.'), 'Launch_day.md'));
  await openCreate();
  fireEvent.press(screen.getByTestId('create-file'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/scripts\//)));
  const [script] = await mockRepos.scripts.list();
  expect(script).toMatchObject({ title: 'Launch day', body: 'Hook\nStop scrolling.\nHere is why.' });
  expect(events).toContainEqual(expect.objectContaining({ name: 'script_created', source: 'file' }));
  expect(JSON.stringify(events)).not.toMatch(/Launch|scrolling/);
});

it.each([
  [utf8('   '), 'That file has no text.'],
  [new Uint8Array([0xf9, 0xec, 0xe5, 0xed]), 'That file isn’t plain text. Save it as .txt (UTF-8) and try again.'],
])('explains a file it cannot use and creates nothing', async (bytes, message) => {
  mockPick.mockResolvedValue(importTextFile(bytes, 'x.txt'));
  await openCreate();
  fireEvent.press(screen.getByTestId('create-file'));
  expect(await screen.findByText(message)).toBeTruthy();
  expect(await mockRepos.scripts.list()).toHaveLength(0);
  expect(mockReplace).not.toHaveBeenCalled();
});

it('does nothing when the picker is cancelled', async () => {
  mockPick.mockResolvedValueOnce(null);
  await openCreate();
  fireEvent.press(screen.getByTestId('create-file'));
  await waitFor(() => expect(mockPick).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(/That file|Couldn’t/)).toBeNull();
  expect(await mockRepos.scripts.list()).toHaveLength(0);
});

it('reports a picker failure', async () => {
  mockPick.mockRejectedValueOnce(new Error('picker'));
  await openCreate();
  fireEvent.press(screen.getByTestId('create-file'));
  expect(await screen.findByText('Couldn’t open that file. Try again.')).toBeTruthy();
});

// expo-sqlite on iOS binds text as a C string, so a U+0000 from the clipboard cut the script there.
it('pastes a clip with U+0000 without passing the NUL to storage, keeping spaces and lines', async () => {
  const clipboard = require('expo-clipboard') as { getStringAsync: jest.Mock };
  clipboard.getStringAsync.mockImplementationOnce(async () => ' Hook\u0000 line\n\n\n  Second\u0000 ');
  const create = jest.spyOn(mockRepos.scripts, 'create');
  await openCreate();
  fireEvent.press(screen.getByTestId('create-paste'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/scripts\//)));
  expect(create).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(create.mock.calls)).not.toContain('\\u0000');
  expect(create).toHaveBeenCalledWith({ title: 'Hook line', body: 'Hook line\n\n\n  Second' });
  expect(events).toContainEqual(expect.objectContaining({ name: 'script_created', source: 'paste' }));
});

// iOS 16+: a denied "Allow Paste" prompt (or Paste from Other Apps = Deny) makes the read come back
// '' while the clipboard does hold the script, so "empty" would be wrong.
describe('paste when iOS denies clipboard access', () => {
  const os = Platform.OS;
  const DENIED =
    'Camfident couldn’t read the clipboard. Allow pasting from other apps in Settings, or long-press in a script’s text and tap Paste.';
  const clipboard = () => require('expo-clipboard') as { getStringAsync: jest.Mock; hasStringAsync: jest.Mock };
  let said: jest.SpyInstance;
  beforeEach(() => {
    said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    said.mockClear();
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    said.mockRestore();
    clipboard().getStringAsync.mockImplementation(async () => '');
    clipboard().hasStringAsync.mockImplementation(async () => false);
  });
  const paste = async (clip: string, hasString: boolean | Error) => {
    clipboard().getStringAsync.mockImplementation(async () => clip);
    clipboard().hasStringAsync.mockImplementation(async () => {
      if (hasString instanceof Error) throw hasString;
      return hasString;
    });
    await openCreate();
    fireEvent.press(screen.getByTestId('create-paste'));
  };

  it('says the app could not read it, announces it, and offers Settings', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    try {
      await paste('', true);
      expect(await screen.findByText(DENIED)).toBeTruthy();
      await waitFor(() => expect(said).toHaveBeenCalledWith(DENIED));
      expect(screen.queryByText('Your clipboard is empty.')).toBeNull();
      fireEvent.press(screen.getByTestId('create-open-settings'));
      expect(openSettings).toHaveBeenCalled();
      expect(await mockRepos.scripts.list()).toHaveLength(0);
      expect(mockReplace).not.toHaveBeenCalled();
    } finally {
      openSettings.mockRestore();
    }
  });

  it.each([
    ['nothing on the clipboard', '', false],
    ['the check fails', '', new Error('pasteboard')],
    ['only spaces on the clipboard', '  \n ', true],
  ] as const)('still says empty when %s', async (_case, clip, hasString) => {
    await paste(clip, hasString);
    expect(await screen.findByText('Your clipboard is empty.')).toBeTruthy();
    expect(screen.queryByTestId('create-open-settings')).toBeNull();
    expect(await mockRepos.scripts.list()).toHaveLength(0);
  });

  it('keeps "empty" on Android, where an empty read is not a denial', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    await paste('', true);
    expect(await screen.findByText('Your clipboard is empty.')).toBeTruthy();
    expect(screen.queryByTestId('create-open-settings')).toBeNull();
  });
});

// VoiceOver ignores the message's live region, and a repeated failure must be heard again.
describe('announcements', () => {
  const os = Platform.OS;
  let said: jest.SpyInstance;
  beforeEach(() => {
    said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    said.mockClear();
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    said.mockRestore();
  });
  // Like the native modules, answers on a later turn of the event loop (not in the same microtask).
  const later = <T,>(f: () => T) => new Promise<T>((resolve, reject) => setImmediate(() => { try { resolve(f()); } catch (e) { reject(e); } }));
  // Past the double-tap guard, so the second tap runs.
  const nextTap = () => act(() => new Promise((r) => setTimeout(r, SINGLE_FLIGHT_HOLD_MS + 50)));

  it('announces an empty clipboard, and again on a second try', async () => {
    (require('expo-clipboard').getStringAsync as jest.Mock).mockImplementation(() => later(() => ''));
    await openCreate();
    fireEvent.press(screen.getByTestId('create-paste'));
    expect(await screen.findByText('Your clipboard is empty.')).toBeTruthy();
    await waitFor(() => expect(said).toHaveBeenCalledWith('Your clipboard is empty.'));
    await nextTap();
    fireEvent.press(screen.getByTestId('create-paste'));
    await waitFor(() => expect(said).toHaveBeenCalledTimes(2));
    expect(said).toHaveBeenLastCalledWith('Your clipboard is empty.');
    expect(await mockRepos.scripts.list()).toHaveLength(0);
  });

  it('announces a file failure, and again on a second try', async () => {
    mockPick.mockImplementation(() => later(() => { throw new Error('picker'); }));
    await openCreate();
    fireEvent.press(screen.getByTestId('create-file'));
    await waitFor(() => expect(said).toHaveBeenCalledWith('Couldn’t open that file. Try again.'));
    await nextTap();
    fireEvent.press(screen.getByTestId('create-file'));
    await waitFor(() => expect(said).toHaveBeenCalledTimes(2));
    expect(said).toHaveBeenLastCalledWith('Couldn’t open that file. Try again.');
  });
});
