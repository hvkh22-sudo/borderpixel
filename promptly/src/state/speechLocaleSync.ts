import { supportedSpeechLocale } from '../features/settings/speechLocales';
import { recognizerLocales } from '../services/speechEngine';
import { useSettings } from './settings';

/**
 * Replaces the current speech locale with a supported locale of the same language when the
 * recognizer rejects it (iOS: "he-US" -> "he-IL"; see supportedSpeechLocale). Runs after the value
 * was set from the device (start-up, Delete all) and never overrides a pick made while the list loads.
 * `alive` lets a caller that unmounted drop the answer. Resolves true if the locale was replaced.
 */
export async function alignSpeechLocale(alive: () => boolean = () => true): Promise<boolean> {
  const current = useSettings.getState().speechLocale;
  const list = await recognizerLocales();
  const next = supportedSpeechLocale(current, list);
  if (!alive() || next === current || useSettings.getState().speechLocale !== current) return false;
  useSettings.getState().set({ speechLocale: next });
  return true;
}
