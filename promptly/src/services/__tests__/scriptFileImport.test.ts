import { MAX_IMPORT_BYTES } from '../../features/scripts/textImport';
import { pickScriptFile } from '../scriptFileImport';

const mockPicker = jest.fn();
const mockCleanInbox = jest.fn(() => 0);
const mockFiles = new Map<string, Uint8Array>();
const mockDeleted: string[] = [];
const mockReads: number[] = [];

// iOS leaves the picker's own copy in tmp/<bundle-id>-Inbox: every import empties it.
jest.mock('../files', () => ({ cleanImportInbox: () => mockCleanInbox() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (o: unknown) => mockPicker(o) }));
jest.mock('expo-file-system', () => ({
  FileMode: { ReadOnly: 'r' },
  File: class {
    mockUri: string;
    constructor(mockPath: string) {
      this.mockUri = mockPath;
    }
    open() {
      const bytes = mockFiles.get(this.mockUri)!;
      return {
        readBytes: async (n: number) => {
          mockReads.push(n);
          return bytes.subarray(0, n);
        },
        close: () => {},
      };
    }
    delete() {
      mockDeleted.push(this.mockUri);
    }
  },
}));

beforeEach(() => {
  mockCleanInbox.mockReset().mockReturnValue(0);
  mockFiles.clear();
  mockDeleted.length = 0;
  mockReads.length = 0;
});

it('reads the picked text file and deletes the picker’s cache copy', async () => {
  mockFiles.set('file:///cache/a.txt', new TextEncoder().encode('Hello'));
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/a.txt', name: 'Intro.txt' }] });
  expect(await pickScriptFile()).toEqual({ ok: true, title: 'Intro', body: 'Hello' });
  expect(mockPicker).toHaveBeenCalledWith(expect.objectContaining({ type: ['text/*'], copyToCacheDirectory: true }));
  expect(mockDeleted).toEqual(['file:///cache/a.txt']);
  expect(mockCleanInbox).toHaveBeenCalledTimes(1);
});

it('reads at most one byte past the limit', async () => {
  mockFiles.set('file:///cache/big.txt', new Uint8Array(MAX_IMPORT_BYTES * 3).fill(0x61));
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/big.txt', name: 'big.txt' }] });
  expect(await pickScriptFile()).toEqual({ ok: false, error: 'tooLarge' });
  expect(mockReads).toEqual([MAX_IMPORT_BYTES + 1]);
  expect(mockCleanInbox).toHaveBeenCalledTimes(1);
});

it('empties the picker Inbox even when reading fails, and a failing clean-up does not mask the result', async () => {
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/missing.txt', name: 'x.txt' }] });
  await expect(pickScriptFile()).rejects.toThrow();
  expect(mockCleanInbox).toHaveBeenCalledTimes(1);
  mockFiles.set('file:///cache/a.txt', new TextEncoder().encode('Hi'));
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/a.txt', name: 'a.txt' }] });
  mockCleanInbox.mockImplementation(() => {
    throw new Error('EPERM');
  });
  expect(await pickScriptFile()).toEqual({ ok: true, title: 'a', body: 'Hi' });
});

it('returns null when cancelled', async () => {
  mockPicker.mockResolvedValue({ canceled: true, assets: null });
  expect(await pickScriptFile()).toBeNull();
  expect(mockCleanInbox).not.toHaveBeenCalled();
});
