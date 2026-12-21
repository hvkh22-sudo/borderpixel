/** Lets the user pick a backup file and returns its decoded text, or null if cancelled. */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import { decodeText } from '../features/scripts/textImport';
import { BackupError } from '../storage/backup';
import { cleanImportInbox } from './files';

/**
 * Far above any real backup (thousands of scripts with their version history), low enough that a
 * wrong pick (a video, a disk image) is refused before it is read into memory.
 */
export const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

export async function pickBackupText(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true, multiple: false });
  const asset = res.canceled ? undefined : res.assets[0];
  if (!asset) return null;
  const file = new File(asset.uri);
  try {
    const size = typeof asset.size === 'number' ? asset.size : file.size;
    if (typeof size === 'number' && size > MAX_BACKUP_BYTES) throw new BackupError('too_large', String(size));
    // The native read handles UTF-8 (a BOM is kept on Android and dropped here). A backup re-saved
    // by Windows Notepad or PowerShell as UTF-16 with a BOM comes back as replacement characters
    // and NULs: only then are the bytes decoded in JS (decodeText: UTF-16 with a BOM, or strict
    // UTF-8), so an ordinary backup of up to MAX_BACKUP_BYTES keeps the fast native read.
    const text = await file.text();
    if (!looksMisdecoded(text)) return text.replace(/^\uFEFF/, '');
    const decoded = decodeText(await file.bytes());
    if (decoded === null) throw new BackupError('invalid_json', 'not text');
    return decoded;
  } finally {
    try {
      file.delete(); // the picker's cache copy (it holds every script in plain text), not the user's file
    } catch {
      // A leftover copy in the cache is harmless and the system clears it.
    }
    try {
      cleanImportInbox(); // iOS: the system's own copy of the picked file in tmp/<bundle-id>-Inbox
    } catch {
      // Best effort: "Delete all my data" retries it.
    }
  }
}

/** UTF-16 read as UTF-8: the BOM becomes replacement characters and ASCII gains NULs. */
function looksMisdecoded(text: string): boolean {
  return text.startsWith('\uFFFD') || text.slice(0, 64).includes('\u0000');
}
