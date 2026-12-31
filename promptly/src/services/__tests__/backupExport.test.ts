/* The scripts backup holds every script in plain text: it is written only to the exports cache, which
 * cleanExports empties of backups at the next launch (files.test.ts). */
import { shareScriptsBackup } from '../backupExport';

const mockCalls: string[] = [];
const mockSharing = { available: true };

jest.mock('expo-sharing', () => ({
  isAvailableAsync: async () => mockSharing.available,
  shareAsync: async (uri: string) => {
    mockCalls.push(`share:${uri}`);
  },
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}${name}`;
    }
    exists = false;
    delete() {}
    async write() {
      mockCalls.push(`write:${this.uri}`);
    }
  }
  return { File };
});
jest.mock('../files', () => ({
  exportsDir: () => ({ uri: 'file:///cache/exports/' }),
}));

beforeEach(() => {
  mockCalls.length = 0;
  mockSharing.available = true;
});

test('the backup is written to the exports cache and then shared', async () => {
  await expect(shareScriptsBackup('{}', 'camfident-scripts-2026-12-13.json', 'Export')).resolves.toBe('shared');
  expect(mockCalls).toEqual([
    'write:file:///cache/exports/camfident-scripts-2026-12-13.json',
    'share:file:///cache/exports/camfident-scripts-2026-12-13.json',
  ]);
});

test('nothing is written when the share sheet is unavailable', async () => {
  mockSharing.available = false;
  await expect(shareScriptsBackup('{}', 'camfident-scripts-2026-12-13.json', 'Export')).resolves.toBe('unavailable');
  expect(mockCalls).toEqual([]);
});
