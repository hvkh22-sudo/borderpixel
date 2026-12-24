/**
 * User preferences (persisted in the local KV store). Teleprompter display
 * settings persist across sessions as required by the spec.
 */
import { create } from 'zustand';

import type { CaptionPosition } from '../features/captions/captionStyles';
import { deviceSpeechLocale } from '../features/settings/speechLocales';

export type ScrollMode = 'manual' | 'timed' | 'voice';
export type Appearance = 'system' | 'light' | 'dark';
export type TextAlign = 'left' | 'center';

export interface PrompterSettings {
  fontSize: number;
  lineHeight: number;
  /** Fraction of the screen width used by text (narrow = less eye movement). */
  textWidth: number;
  fontWeight: '500' | '700' | '800';
  align: TextAlign;
  textOpacity: number;
  /** Dim layer behind the text, over the camera preview. */
  backdropOpacity: number;
  mirror: boolean;
  /** Reading line position from top (0..1). Near top = closer to the lens. */
  readingLine: number;
  highContrast: boolean;
  showReadingGuide: boolean;
  wpm: number;
  countdownSec: 0 | 3 | 5 | 10;
  mode: ScrollMode;
}

export interface CameraSettings {
  position: 'front' | 'back';
  /** Intended video frame. The file follows the screen orientation; this sets the target size and hints. */
  orientation: 'portrait' | 'landscape';
  resolution: '1080p' | '720p';
  fps: 30 | 60;
  /** Record screen: shade where short-video apps put their buttons and captions (preview only). */
  safeZoneGuide: boolean;
}

export interface SettingsState {
  hydrated: boolean;
  appearance: Appearance;
  onboardingDone: boolean;
  analyticsEnabled: boolean;
  /** Explicit consent to send AI Studio text to the named AI provider (Apple 5.1.2(i)). */
  aiConsent: boolean;
  speechLocale: string;
  prompter: PrompterSettings;
  camera: CameraSettings;
  /** Default caption position for new captions (set by recording presets). */
  captionPosition: CaptionPosition;
  /** Word-by-word caption highlight (Pro; needs measured word timing). */
  captionWordHighlight: boolean;
  /** Bluetooth page-turner / keyboard controls the teleprompter on the record screen. */
  remoteEnabled: boolean;
  /** Opt-in: the remote's Enter key starts/stops recording. Off by default (ambiguous key). */
  remoteRecordToggle: boolean;
}

export const DEFAULT_PROMPTER: PrompterSettings = {
  fontSize: 30,
  lineHeight: 1.35,
  textWidth: 0.86,
  fontWeight: '700',
  align: 'left',
  textOpacity: 1,
  backdropOpacity: 0.45,
  mirror: false,
  readingLine: 0.22,
  highContrast: false,
  showReadingGuide: true,
  wpm: 150,
  countdownSec: 3,
  mode: 'timed',
};

export const DEFAULT_SETTINGS: SettingsState = {
  hydrated: false,
  appearance: 'system',
  onboardingDone: false,
  analyticsEnabled: false,
  aiConsent: false,
  speechLocale: 'en-US',
  prompter: DEFAULT_PROMPTER,
  camera: { position: 'front', orientation: 'portrait', resolution: '1080p', fps: 30, safeZoneGuide: false },
  captionPosition: 'lower',
  captionWordHighlight: false,
  remoteEnabled: true,
  remoteRecordToggle: false,
};

interface SettingsActions {
  hydrate(saved: Partial<SettingsState>): void;
  set(patch: Partial<Omit<SettingsState, 'prompter' | 'camera' | 'hydrated'>>): void;
  setPrompter(patch: Partial<PrompterSettings>): void;
  setCamera(patch: Partial<CameraSettings>): void;
  reset(): void;
}

export type SettingsStore = SettingsState & SettingsActions;

let resets = 0;

/** How many times the settings were reset (Delete all): a late read of storage must not undo one. */
export function settingsResets(): number {
  return resets;
}

export const useSettings = create<SettingsStore>((set) => ({
  ...DEFAULT_SETTINGS,
  hydrate: (saved) =>
    set({
      ...DEFAULT_SETTINGS,
      ...saved,
      prompter: { ...DEFAULT_PROMPTER, ...saved.prompter },
      camera: { ...DEFAULT_SETTINGS.camera, ...saved.camera },
      hydrated: true,
    }),
  set: (patch) => set(patch),
  setPrompter: (patch) => set((s) => ({ prompter: { ...s.prompter, ...patch } })),
  setCamera: (patch) => set((s) => ({ camera: { ...s.camera, ...patch } })),
  // Back to defaults, but speech follows the device language as on first launch (not en-US).
  reset: () => {
    resets++;
    set({ ...DEFAULT_SETTINGS, speechLocale: deviceSpeechLocale(), hydrated: true, onboardingDone: true });
  },
}));

export function persistableSettings(s: SettingsState): Omit<SettingsState, 'hydrated'> {
  const { hydrated: _h, ...rest } = s;
  return rest;
}

/** The keys that differ between two states; prompter and camera per field ("prompter.wpm"). */
export function changedSettingKeys(next: SettingsState, prev: SettingsState): string[] {
  const diff = (a: object, b: object, prefix: string) =>
    Object.entries(a)
      .filter(([k, v]) => typeof v !== 'function' && v !== (b as Record<string, unknown>)[k])
      .map(([k]) => prefix + k);
  const { prompter, camera, hydrated: _h, ...rest } = next;
  return [...diff(rest, prev, ''), ...diff(prompter, prev.prompter, 'prompter.'), ...diff(camera, prev.camera, 'camera.')];
}

/** `saved` with the keys changed in this session (see `changedSettingKeys`) taken from `current`. */
export function overlayChanges(saved: Partial<SettingsState>, current: SettingsState, keys: Iterable<string>): Partial<SettingsState> {
  const out: Record<string, unknown> = {
    ...saved,
    prompter: { ...DEFAULT_PROMPTER, ...saved.prompter },
    camera: { ...DEFAULT_SETTINGS.camera, ...saved.camera },
  };
  for (const key of keys) {
    const [head, field] = key.split('.') as [keyof SettingsState, string?];
    if (field) (out[head] as Record<string, unknown>)[field] = (current[head] as unknown as Record<string, unknown>)[field];
    else out[head] = current[head];
  }
  return out as Partial<SettingsState>;
}
