/**
 * SpeechEngine implementation over expo-speech-recognition (SFSpeechRecognizer
 * on iOS, android.speech.SpeechRecognizer on Android).
 *
 * IMPORTANT (see docs/architecture/voice-follow.md): running this while the
 * camera records audio is the project's main technical risk. On iOS we keep
 * the shared AVAudioSession in playAndRecord + mixWithOthers so the capture
 * session and the recognizer can share the microphone. On Android, concurrent
 * capture behaviour depends on OS version and recognizer service; Voice Follow
 * must stay behind the `voiceFollow` feature flag until the on-device PoC
 * matrix (docs/testing/device-matrix.md) passes.
 */
import { File } from 'expo-file-system';
import {
  AVAudioSessionCategory,
  AVAudioSessionCategoryOptions,
  AVAudioSessionMode,
  ExpoSpeechRecognitionModule,
} from 'expo-speech-recognition';
import { Platform } from 'react-native';

import { type AudioTiming, serializeAudioTiming, withSegment } from '../features/recording/audioTiming';
import { canonicalSpeechLocale } from '../features/settings/speechLocales';
import type { PersistedAudio, SpeechEngine, SpeechErrorCode, SpeechStartOptions } from '../features/voice-follow/voiceFollowController';
import type { TKey } from '../localization/i18n';
import { track } from './analytics';

/** Writes text to a file URI (replaced in tests). Best effort: a failure only loses the timing file. */
export type TimingWriter = (uri: string, text: string) => void;

const writeTimingFile: TimingWriter = (uri, text) => {
  const f = new File(uri);
  if (f.exists) f.delete();
  f.create();
  f.writeSync(text);
};

const KNOWN_ERRORS: ReadonlySet<SpeechErrorCode> = new Set([
  'not-allowed',
  'language-not-supported',
  'audio-capture',
  'network',
  'interrupted',
  'service-not-allowed',
]);

/** Errors that are part of normal operation and should restart silently. */
const BENIGN_ERRORS = new Set(['no-speech', 'speech-timeout', 'aborted', 'nomatch']);
/**
 * Android recognizer hiccups, typical right after the automatic restart: retried with backoff
 * a few times before Voice Follow reports an error.
 */
const TRANSIENT_ERRORS = new Set(['busy', 'client', 'too-many-requests']);
/**
 * The same kind of hiccup under iOS names: a busy input, a route change, Apple error 203 and every
 * unknown error arrive as 'audio-capture'; a restarted speech process (1101, 1107) as 'network'.
 * The library sends 'end' after each, so the same restart path retries them.
 */
const IOS_TRANSIENT_ERRORS = new Set(['audio-capture', 'network']);
const isTransient = (error: string): boolean =>
  TRANSIENT_ERRORS.has(error) || (Platform.OS === 'ios' && IOS_TRANSIENT_ERRORS.has(error));
const MAX_TRANSIENT_RETRIES = 3;
/** With separate audio the recognizer is the take's only microphone: try harder before giving up. */
const MAX_TRANSIENT_RETRIES_PERSISTING = 10;

export class ExpoSpeechEngine implements SpeechEngine {
  private running = false;
  private lastOptions: SpeechStartOptions | null = null;
  private audioStartedAt = new Map<string, number>();
  /** Segment timing of the current take, mirrored to `<take>_audio.json` (see audioTiming.ts). */
  private timing: AudioTiming | null = null;

  constructor(private readonly writeTiming: TimingWriter = writeTimingFile) {}

  /** Records when a persisted audio file of this take started, next to the take. */
  private noteAudioStart(uri: string, timestamp: number): void {
    const o = this.lastOptions;
    if (!this.timing || !o?.audioFilePrefix) return;
    const file = uri.slice(uri.lastIndexOf('/') + 1);
    if (!file.startsWith(o.audioFilePrefix.slice(o.audioFilePrefix.lastIndexOf('/') + 1))) return;
    this.timing = withSegment(this.timing, { file, startedAt: timestamp });
    try {
      this.writeTiming(`${o.audioFilePrefix}_audio.json`, serializeAudioTiming(this.timing));
    } catch {
      // Best effort: the normal path merges from in-memory timing; this file only helps after a crash.
    }
  }
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  /** A native session was started and has not reported 'end' yet. */
  private nativeActive = false;
  /**
   * 'end' events still owed by sessions we stopped. A stop followed quickly by a
   * new start (Android) delivers the old session's 'end' while the new one runs;
   * it must neither restart the recognizer (double start → busy error) nor be
   * treated as the new session ending.
   */
  private staleEnds = 0;
  /** Consecutive transient errors since the last result (backoff and give-up count). */
  private transientErrors = 0;

  /** Number of the next persisted audio file in this take (one per native session). */
  private audioIndex = 0;

  async start(options: SpeechStartOptions): Promise<void> {
    this.lastOptions = options;
    this.audioIndex = 0;
    // A file of an earlier take whose audioend never came must not hold up (or join) this take.
    this.audioStartedAt.clear();
    this.timing =
      options.persistAudio && options.audioFilePrefix && options.recordingStartedAt != null
        ? { version: 1, recordingStartedAt: options.recordingStartedAt, segments: [] }
        : null;
    this.running = true;
    this.transientErrors = 0;
    this.clearRestart();
    this.startNative();
  }

  private startNative(): void {
    const o = this.lastOptions;
    if (!o) return;
    this.nativeActive = true;
    ExpoSpeechRecognitionModule.start({
      lang: o.locale,
      interimResults: true,
      continuous: true,
      maxAlternatives: 1,
      // Short, distinctive phrases from the script bias recognition.
      contextualStrings: o.contextualStrings.slice(0, 100),
      requiresOnDeviceRecognition: o.onDevice,
      addsPunctuation: false,
      recordingOptions: o.persistAudio ? persistOptions(o.audioFilePrefix, this.audioIndex++) : undefined,
      iosTaskHint: 'dictation',
      // No allowBluetooth: this session applies after recording has started, so a headset mic
      // (low quality) could take over from the phone's mic in the middle of the take.
      iosCategory: {
        category: AVAudioSessionCategory.playAndRecord,
        categoryOptions: [
          AVAudioSessionCategoryOptions.mixWithOthers,
          AVAudioSessionCategoryOptions.defaultToSpeaker,
        ],
        mode: AVAudioSessionMode.videoRecording,
      },
      androidIntentOptions: {
        EXTRA_LANGUAGE_MODEL: 'free_form',
        // Keep the session open across natural pauses.
        EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 10_000,
        EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 10_000,
      },
    });
  }

  async stop(): Promise<void> {
    this.running = false;
    this.clearRestart();
    if (this.nativeActive) {
      this.nativeActive = false;
      this.staleEnds++;
    }
    // stop() (not abort) lets the recognizer finalize persisted audio files.
    ExpoSpeechRecognitionModule.stop();
  }

  /** A persisted audio file has started and its audioend (the segment) has not arrived yet. */
  hasPendingAudio(): boolean {
    return this.audioStartedAt.size > 0;
  }

  private clearRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  onResult(cb: Parameters<SpeechEngine['onResult']>[0]): () => void {
    const sub = ExpoSpeechRecognitionModule.addListener('result', (e) => {
      const best = e.results[0];
      if (best) {
        this.transientErrors = 0;
        cb({ transcript: best.transcript, isFinal: e.isFinal });
      }
    });
    return () => sub.remove();
  }

  onError(cb: Parameters<SpeechEngine['onError']>[0]): () => void {
    const sub = ExpoSpeechRecognitionModule.addListener('error', (e) => {
      if (BENIGN_ERRORS.has(e.error)) return;
      // A late error from a session we already stopped is not about the current one.
      if (this.staleEnds > 0) return;
      // No session of our own: the error belongs to another engine over the same native recognizer
      // (two Record screens stacked by a deep link).
      if (!this.running && !this.nativeActive) return;
      const maxRetries = this.lastOptions?.persistAudio ? MAX_TRANSIENT_RETRIES_PERSISTING : MAX_TRANSIENT_RETRIES;
      if (isTransient(e.error) && this.running && this.transientErrors < maxRetries) {
        this.transientErrors++;
        return; // the session's 'end' restarts it, with backoff
      }
      const code = KNOWN_ERRORS.has(e.error as SpeechErrorCode) ? (e.error as SpeechErrorCode) : 'unknown';
      this.running = false;
      cb(code, e.message);
    });
    return () => sub.remove();
  }

  /** Session bookkeeping lives in this listener: register exactly one onEnd per engine. */
  onEnd(cb: () => void): () => void {
    const sub = ExpoSpeechRecognitionModule.addListener('end', () => {
      if (this.staleEnds > 0) {
        // End of a session we stopped earlier, not of the current one.
        this.staleEnds--;
        return;
      }
      this.nativeActive = false;
      cb();
      // Android (and iOS on long sessions) end sessions on their own; restart
      // quickly so following continues. Position is kept by the aligner.
      if (this.running) {
        this.clearRestart();
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (this.running && !this.nativeActive) this.startNative();
        }, this.transientErrors > 0 ? Math.min(2000, 300 * this.transientErrors) : Platform.OS === 'android' ? 50 : 150);
      }
    });
    return () => sub.remove();
  }

  onAudioPersisted(cb: (a: PersistedAudio) => void): () => void {
    const start = ExpoSpeechRecognitionModule.addListener('audiostart', (e) => {
      if (e.uri) {
        this.audioStartedAt.set(e.uri, e.timestamp);
        this.noteAudioStart(e.uri, e.timestamp);
      }
    });
    const end = ExpoSpeechRecognitionModule.addListener('audioend', (e) => {
      if (!e.uri) return;
      const startedAt = this.audioStartedAt.get(e.uri);
      this.audioStartedAt.delete(e.uri);
      if (startedAt != null) cb({ uri: e.uri, startedAt });
    });
    return () => {
      start.remove();
      end.remove();
    };
  }
}

export type PersistOptions = {
  persist: true;
  outputDirectory?: string;
  outputFileName?: string;
  outputSampleRate?: number;
  outputEncoding?: 'pcmFormatInt16';
};

/**
 * Fixed file format of the recognizer's WAV on iOS. Without it the library creates the file in the
 * input format of the first audio engine and writes raw buffers into it; an audio route change
 * (AirPods or a headset connecting or disconnecting) rebuilds the engine at another input rate
 * (Bluetooth HFP 16/24 kHz vs ~48 kHz built-in) and keeps writing into the same file, so the rest of
 * the take plays at the wrong speed. With an output rate the library writes through an
 * AVAudioConverter that it rebuilds for each engine, so the file keeps one format. 16 kHz / 16-bit is
 * what Android's recorder writes and what HFP delivers: buffers are only ever downsampled or copied.
 */
const IOS_FILE_FORMAT = { outputSampleRate: 16000, outputEncoding: 'pcmFormatInt16' } as const;

/**
 * Recognizer audio files for a take: next to its video as `take_X_audio_N.wav` (a durable location
 * that recovery, take deletion and Delete all already handle), or the OS cache without a prefix.
 * Android's recorder is fixed at 16 kHz and ignores the file-format fields, so they are iOS only.
 */
export function persistOptions(prefix: string | undefined, index: number, os: string = Platform.OS): PersistOptions {
  const format = os === 'ios' ? IOS_FILE_FORMAT : {};
  if (!prefix) return { persist: true, ...format };
  const slash = prefix.lastIndexOf('/');
  if (slash <= 0 || slash === prefix.length - 1) return { persist: true, ...format };
  return { persist: true, outputDirectory: prefix.slice(0, slash), outputFileName: `${prefix.slice(slash + 1)}_audio_${index}.wav`, ...format };
}

/**
 * Whether iOS Speech Recognition was never asked. Read for the funnel event only, so a failed read
 * counts as "asked" and never blocks the permission flow.
 */
async function speechRecognizerUndeterminedIos(): Promise<boolean> {
  try {
    return (await ExpoSpeechRecognitionModule.getSpeechRecognizerPermissionsAsync()).status === 'undetermined';
  } catch {
    return false;
  }
}

/**
 * Asks for speech access unless it is already granted. A refused permission is always requested:
 * Android caches "blocked" and only a request result updates that cache, so getPermissionsAsync keeps
 * reporting canAskAgain: false after the user picks "Ask every time" in Settings or after an
 * auto-reset. A truly blocked permission (Android) answers denied without any UI.
 * On iOS the combined state is denied when either the microphone or Speech Recognition is, so with
 * the microphone denied it says canAskAgain: false while Speech Recognition may never have been
 * asked: the request then shows the Speech Recognition dialog (and still answers denied). With both
 * already answered, the request shows nothing.
 * The funnel event is only for a shown prompt: the cached state said it could ask, iOS Speech
 * Recognition was undetermined, or the answer differs from the cached block (which only a shown
 * prompt changes).
 */
export async function ensureSpeechPermission(): Promise<boolean> {
  const current = await ExpoSpeechRecognitionModule.getPermissionsAsync();
  if (current.granted) return true;
  const speechUndetermined = !current.canAskAgain && Platform.OS === 'ios' && (await speechRecognizerUndeterminedIos());
  const res = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  const prompted = current.canAskAgain || speechUndetermined || res.granted || res.canAskAgain === true;
  if (prompted) track({ name: 'permission_result', permission: 'speech', granted: res.granted });
  return res.granted;
}

const PERMISSION_DENIED_KEYS = {
  voiceFollow: { other: 'record.voicePermission', android: 'record.voicePermissionAndroid' },
  captions: { other: 'captions.errors.permission_denied', android: 'captions.errors.permission_denied_android' },
} as const satisfies Record<string, { other: TKey; android: TKey }>;

/**
 * Copy for a refused speech permission. On Android it is RECORD_AUDIO alone ("Microphone" in
 * Settings; there is no speech recognition permission); on iOS it is denied when either the
 * microphone or Speech Recognition is off. The copy names what to allow.
 */
export function speechPermissionDeniedKey(feature: keyof typeof PERMISSION_DENIED_KEYS, os: string = Platform.OS): TKey {
  const keys = PERMISSION_DENIED_KEYS[feature];
  return os === 'android' ? keys.android : keys.other;
}

/**
 * Locales the speech recognizer accepts, or [] when unknown. Asked on iOS only: SFSpeechRecognizer
 * takes nothing but an exact entry of this list, and the list is complete there. On Android the
 * recognizer accepts tags it does not list (the list covers on-device models only, and is empty
 * before Android 13), so it must not be used to rewrite a speech locale.
 */
export async function recognizerLocales(os: string = Platform.OS): Promise<string[]> {
  if (os !== 'ios') return [];
  try {
    const res = await ExpoSpeechRecognitionModule.getSupportedLocales({});
    return Array.isArray(res?.locales) ? res.locales.filter((l): l is string => typeof l === 'string') : [];
  } catch {
    return [];
  }
}

export interface SpeechCapabilities {
  available: boolean;
  onDevice: boolean;
}

export function getSpeechCapabilities(): SpeechCapabilities {
  try {
    return {
      available: ExpoSpeechRecognitionModule.isRecognitionAvailable(),
      onDevice: ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
    };
  } catch {
    return { available: false, onDevice: false };
  }
}

/** Whether Android has an on-device model installed for a speech locale, by canonical locale. */
const installedOnDevice = new Map<string, boolean>();
/** Upper bound of the installed-languages query at take start (the library sets none). */
const INSTALLED_LOCALES_TIMEOUT_MS = 1500;
/**
 * Set for the app session once the installed-languages query timed out: the recognizer service did
 * not answer, so it is not asked again (each query waits the full limit and leaves its on-device
 * SpeechRecognizer behind, since the library destroys it only in the answer callbacks).
 */
let installedLocalesUnreadable = false;
/**
 * First Android API level whose getSupportedLocales reads installed languages (13, TIRAMISU). Before
 * it expo-speech-recognition answers an empty list on every phone, and requesting on-device
 * recognition only adds EXTRA_PREFER_OFFLINE to the system recognizer (the forced on-device
 * recognizer, which fails for a language without a model, needs Android 13).
 */
const ANDROID_INSTALLED_LOCALES_API = 33;

/** Android's installed on-device languages, or null when they cannot be read (error or timeout). */
async function installedOnDeviceLocales(): Promise<string[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), INSTALLED_LOCALES_TIMEOUT_MS);
  });
  try {
    const res = await Promise.race([ExpoSpeechRecognitionModule.getSupportedLocales({}), timeout]);
    if (res === 'timeout') {
      installedLocalesUnreadable = true;
      return null;
    }
    return Array.isArray(res?.installedLocales) ? res.installedLocales.filter((l): l is string => typeof l === 'string' && l !== '') : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether Voice Follow asks for on-device recognition for a take in `locale` ("Camfident requests
 * on-device processing where available", privacy screen and policy). On iOS it is always asked for:
 * the library applies it only when the recognizer for the chosen speech language supports it
 * (ExpoSpeechRecognizer.prepareRequest), while supportsOnDeviceRecognition() checks the phone's
 * default language, so a script in another language could go to Apple's servers although an
 * on-device model for it existed (privacy review 2026-12-10).
 * On Android 13+ (API 33), forcing the on-device recognizer fails every session
 * (ERROR_LANGUAGE_UNAVAILABLE) for a language whose offline model is not installed, and
 * supportsOnDeviceRecognition() does not depend on the language. So it is asked for only when the
 * on-device recognizer lists the take's language as installed (getSupportedLocales().installedLocales,
 * compared in canonical form); otherwise the system recognizer may work online, as the privacy copy
 * says. An empty list there is a real answer (no model installed): the library returns its other
 * empty lists only without an on-device recognizer, which supportsOnDeviceRecognition() already
 * rules out. A successful answer is kept per locale. A list that cannot be read keeps asking for
 * on-device recognition (the earlier behaviour, never sending speech online on a guess): after an
 * error it is read again for the next take; after a timeout (no answer within 1.5 s) it is not read
 * again for the app session, so later takes start at once (a language already answered keeps its
 * answer, so one read as not installed is never forced on-device).
 * Before Android 13 the library cannot read installed languages (always an empty list) and requesting
 * on-device recognition only prefers offline processing, so it is asked for whenever the phone has an
 * on-device recognizer, without the query.
 */
export async function wantsOnDeviceRecognition(locale: string, os: string = Platform.OS): Promise<boolean> {
  if (os === 'ios') return true;
  if (!getSpeechCapabilities().onDevice) return false;
  if (Number(Platform.Version) < ANDROID_INSTALLED_LOCALES_API) return true;
  const wanted = canonicalSpeechLocale(locale);
  const known = installedOnDevice.get(wanted);
  if (known !== undefined) return known;
  if (installedLocalesUnreadable) return true;
  const list = await installedOnDeviceLocales();
  if (!list) return true;
  const installed = list.some((l) => canonicalSpeechLocale(l) === wanted);
  installedOnDevice.set(wanted, installed);
  return installed;
}

/** Distinctive words/phrases from the script to bias the recognizer. */
export function contextualStringsFor(script: string): string[] {
  const words = script.match(/[\p{L}\p{M}\p{N}'’-]{6,}/gu) ?? [];
  return Array.from(new Set(words.map((w) => w.toLowerCase()))).slice(0, 100);
}
