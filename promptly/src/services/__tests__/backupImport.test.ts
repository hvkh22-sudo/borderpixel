import { BackupError } from '../../storage/backup';
import { MAX_BACKUP_BYTES, pickBackupText } from '../backupImport';

const mockPicker = jest.fn();
const mockCleanInbox = jest.fn(() => 0);
const mockFiles = new Map<string, { text: string; size: number }>();
const mockDeleted: string[] = [];
const mockRead: string[] = [];

// iOS leaves the picker's own copy in tmp/<bundle-id>-Inbox: every import empties it.
jest.mock('../files', () => ({ cleanImportInbox: () => mockCleanInbox() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: (o: unknown) => mockPicker(o) }));
jest.mock('expo-file-system', () => ({
  File: class {
    mockUri: string;
    constructor(mockPath: string) {
      this.mockUri = mockPath;
    }
    get size() {
      return mockFiles.get(this.mockUri)!.size;
    }
    async text() {
      mockRead.push(this.mockUri);
      return mockFiles.get(this.mockUri)!.text;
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
  mockRead.length = 0;
});

it('returns the text and deletes the picker’s cache copy (it holds every script in plain text)', async () => {
  mockFiles.set('file:///cache/b.json', { text: '{"format":"x"}', size: 14 });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/b.json', name: 'b.json', size: 14 }] });
  await expect(pickBackupText()).resolves.toBe('{"format":"x"}');
  expect(mockDeleted).toEqual(['file:///cache/b.json']);
  expect(mockCleanInbox).toHaveBeenCalledTimes(1);
});

it('still returns the text when the Inbox clean-up throws', async () => {
  mockFiles.set('file:///cache/b.json', { text: 'y', size: 1 });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/b.json', name: 'b.json', size: 1 }] });
  mockCleanInbox.mockImplementation(() => {
    throw new Error('EPERM');
  });
  await expect(pickBackupText()).resolves.toBe('y');
});

it('refuses a file over the cap before reading it, and still deletes the copy', async () => {
  mockFiles.set('file:///cache/big.mov', { text: 'x', size: MAX_BACKUP_BYTES + 1 });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/big.mov', name: 'big.mov', size: MAX_BACKUP_BYTES + 1 }] });
  const err = await pickBackupText().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(BackupError);
  expect((err as BackupError).code).toBe('too_large');
  expect(mockRead).toEqual([]);
  expect(mockDeleted).toEqual(['file:///cache/big.mov']);
  expect(mockCleanInbox).toHaveBeenCalledTimes(1);
});

it('uses the file size when the picker does not report one', async () => {
  mockFiles.set('file:///cache/c.json', { text: 'x', size: MAX_BACKUP_BYTES + 10 });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/c.json', name: 'c.json' }] });
  await expect(pickBackupText()).rejects.toMatchObject({ code: 'too_large' });
});

it('returns null when the user cancels, without touching any file', async () => {
  mockPicker.mockResolvedValue({ canceled: true, assets: null });
  await expect(pickBackupText()).resolves.toBeNull();
  expect(mockDeleted).toEqual([]);
  expect(mockCleanInbox).not.toHaveBeenCalled();
});
