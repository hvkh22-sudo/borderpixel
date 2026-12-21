/**
 * @jest-environment node
 */
/* New video › Import a text file: the picked file becomes a script; bad files get a message. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { importTextFile } from '../../features/scripts/textImport';
import { SINGLE_FLIGHT_HOLD_MS } from '../../hooks/useSingleFlight';
import { setAnalyticsSink, type AnalyticsEvent } from '../../services/analytics';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPick = jest.fn();
const mockReplace = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/scriptFileImport', () => ({ pickScriptFile: () => mockPick() }));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(async () => '') }));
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
