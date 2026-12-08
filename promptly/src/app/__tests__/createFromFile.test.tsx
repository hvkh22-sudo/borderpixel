/**
 * @jest-environment node
 */
/* New video › Import a text file: the picked file becomes a script; bad files get a message. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { importTextFile } from '../../features/scripts/textImport';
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
