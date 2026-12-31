/**
 * Reading text for Paste, telling an empty clipboard apart from one iOS would not let us read.
 *
 * iOS 16+: when the user denies the "Allow Paste" prompt, or Settings › Camfident › Paste from
 * Other Apps is Deny, `UIPasteboard.general.string` is nil and expo-clipboard resolves ''. The
 * clipboard still holds their text, so saying "empty" would be false. `hasStringAsync`
 * (`UIPasteboard.hasStrings`) only checks the type of what is there and never shows the prompt.
 *
 * Only an exact '' counts as a possible denial: text made of spaces was read, so it is empty.
 * Android keeps "empty": a foreground app reads the clipboard without a prompt, and
 * `hasStringAsync` there only says the clip is text, so text that reads as '' really is empty.
 *
 * U+0000 is removed from the text (nothing else is changed): expo-sqlite on iOS would cut the
 * stored script at it. A clip of only NUL and spaces is empty.
 */
import * as Clipboard from 'expo-clipboard';
import { Platform } from 'react-native';

import { stripNul } from '../storage/repositories';

export type ClipboardRead = { kind: 'text'; text: string } | { kind: 'empty' } | { kind: 'denied' };

export async function readClipboardText(): Promise<ClipboardRead> {
  const text = await Clipboard.getStringAsync();
  const clean = stripNul(text);
  if (clean.trim()) return { kind: 'text', text: clean };
  if (text === '' && Platform.OS === 'ios' && (await hasString())) return { kind: 'denied' };
  return { kind: 'empty' };
}

async function hasString(): Promise<boolean> {
  try {
    return (await Clipboard.hasStringAsync()) === true;
  } catch {
    return false;
  }
}
