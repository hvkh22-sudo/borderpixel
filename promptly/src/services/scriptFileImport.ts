/** Lets the user pick a text file (.txt, .md) and returns it as script text. */
import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode } from 'expo-file-system';

import { cleanImportInbox } from './files';
import { importTextFile, MAX_IMPORT_BYTES, type TextImportResult } from '../features/scripts/textImport';

/** Null when the user cancelled the picker. */
export async function pickScriptFile(): Promise<TextImportResult | null> {
  // 'text/*' covers plain text and Markdown on both platforms (iOS maps it to public.text).
  const res = await DocumentPicker.getDocumentAsync({ type: ['text/*'], copyToCacheDirectory: true, multiple: false });
  const asset = res.canceled ? undefined : res.assets[0];
  if (!asset) return null;
  const file = new File(asset.uri);
  try {
    const handle = file.open(FileMode.ReadOnly);
    try {
      // One byte more than allowed is enough to tell "too large" without reading a huge file.
      const bytes = await handle.readBytes(MAX_IMPORT_BYTES + 1);
      return importTextFile(bytes, asset.name);
    } finally {
      handle.close();
    }
  } finally {
    try {
      file.delete(); // the picker's cache copy, not the user's file
    } catch {
      // A leftover copy in the cache is harmless.
    }
    try {
      cleanImportInbox(); // iOS: the system's own copy of the picked file in tmp/<bundle-id>-Inbox
    } catch {
      // Best effort: "Delete all my data" retries it.
    }
  }
}
