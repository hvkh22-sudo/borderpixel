import { BackupError } from '../../storage/backup';
import { MAX_BACKUP_BYTES, pickBackupText } from '../backupImport';

const mockPicker = jest.fn();
const mockCleanInbox = jest.fn(() => 0);
const mockFiles = new Map<string, { text: string; size: number; bytes?: Uint8Array }>();
const mockDeleted: string[] = [];
const mockRead: string[] = [];
const mockBytesRead: string[] = [];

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
      const f = mockFiles.get(this.mockUri)!;
      // Like the native read: lenient UTF-8 that keeps a BOM (Android).
      return f.bytes ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(f.bytes) : f.text;
    }
    async bytes() {
      mockRead.push(this.mockUri);
      mockBytesRead.push(this.mockUri);
      const f = mockFiles.get(this.mockUri)!;
      return f.bytes ?? new TextEncoder().encode(f.text);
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
  mockBytesRead.length = 0;
});

it('returns the text and deletes the picker’s cache copy (it holds every script in plain text)', async () => {
  mockFiles.set('file:///cache/b.json', { text: '{"format":"x"}', size: 14 });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/b.json', name: 'b.json', size: 14 }] });
  await expect(pickBackupText()).resolves.toBe('{"format":"x"}');
  expect(mockDeleted).toEqual(['file:///cache/b.json']);
  expect(mockCleanInbox).toHaveBeenCalledTimes(1);
});

function utf16(text: string, littleEndian: boolean): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out.set(littleEndian ? [0xff, 0xfe] : [0xfe, 0xff]);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[2 + i * 2] = littleEndian ? c & 0xff : c >> 8;
    out[3 + i * 2] = littleEndian ? c >> 8 : c & 0xff;
  }
  return out;
}

// Bug hunt: a backup re-saved by Windows Notepad or PowerShell (UTF-8 with BOM, or UTF-16 with a
// BOM) was refused as not a backup.
it.each([
  ['UTF-8 with BOM', new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('{"format":"x","t":"שלום"}')])],
  ['UTF-16 LE with BOM', utf16('{"format":"x","t":"שלום"}', true)],
  ['UTF-16 BE with BOM', utf16('{"format":"x","t":"שלום"}', false)],
])('decodes a backup saved as %s', async (_name, bytes) => {
  mockFiles.set('file:///cache/w.json', { text: '', size: bytes.length, bytes });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/w.json', name: 'w.json', size: bytes.length }] });
  await expect(pickBackupText()).resolves.toBe('{"format":"x","t":"שלום"}');
  expect(mockDeleted).toEqual(['file:///cache/w.json']);
});

it('refuses a UTF-16 file that cannot be decoded as an invalid backup, and still deletes the copy', async () => {
  const bytes = new Uint8Array([0xff, 0xfe, 0x7b]); // a BOM and half a code unit
  mockFiles.set('file:///cache/bin.json', { text: '', size: bytes.length, bytes });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/bin.json', name: 'bin.json', size: bytes.length }] });
  await expect(pickBackupText()).rejects.toMatchObject({ code: 'invalid_json' });
  expect(mockDeleted).toEqual(['file:///cache/bin.json']);
});

it('keeps the native read for an ordinary UTF-8 backup (no byte decoding in JS)', async () => {
  const bytes = new TextEncoder().encode('{"format":"x","t":"שלום"}');
  mockFiles.set('file:///cache/u.json', { text: '', size: bytes.length, bytes });
  mockPicker.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/u.json', name: 'u.json', size: bytes.length }] });
  await expect(pickBackupText()).resolves.toBe('{"format":"x","t":"שלום"}');
  expect(mockBytesRead).toEqual([]);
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
