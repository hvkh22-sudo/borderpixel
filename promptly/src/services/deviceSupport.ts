/** Collects device facts once and exposes feature support decisions. */
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

import { voiceFollowAudioPlan, type AudioPlan } from '../features/platform/audioStrategy';
import { DeviceFacts, Support, burnInSupport, captionsSupport, voiceFollowSupport } from '../features/platform/support';
import { effectiveFlags, effectiveIosVoiceFollowAudio } from './diagnosticsOverrides';
import { PromptlyMedia } from './nativeMedia';

let cached: DeviceFacts | null = null;
let recognitionProbedAt = 0;
/**
 * How often a "no recognizer" answer is checked again. The probe is a synchronous native call
 * (iOS creates an SFSpeechRecognizer, Android asks the PackageManager), so it is throttled and
 * done only where recognition is read: Voice Follow and captions support, not every deviceFacts().
 */
const RECOGNITION_REPROBE_MS = 3000;

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function deviceFacts(): DeviceFacts {
  // The platform can only differ between calls in tests; re-probe when it does.
  const os: DeviceFacts['os'] = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'other';
  if (cached && cached.os === os) return cached;
  recognitionProbedAt = Date.now();
  cached = {
    os,
    androidApiLevel: Platform.OS === 'android' ? Number(Platform.Version) : 0,
    recognitionAvailable: safe(() => ExpoSpeechRecognitionModule.isRecognitionAvailable(), false),
    recognizerCanPersistAudio: safe(() => ExpoSpeechRecognitionModule.supportsRecording(), false),
    onDeviceRecognitionAvailable: safe(() => ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(), false),
    mediaModuleAvailable: PromptlyMedia.isAvailable(),
  };
  return cached;
}

/**
 * Device facts for a decision that reads recognitionAvailable. Only a "yes" is kept for the session:
 * the OS reports the recognizer unavailable for a while in some states (iOS: SFSpeechRecognizer
 * right after a language change, or offline for a server-backed locale), and caching that "no" hid
 * Voice Follow and the Subscription screen's Upgrade until a restart.
 */
function recognitionFacts(): DeviceFacts {
  const d = deviceFacts();
  if (d.recognitionAvailable || Date.now() - recognitionProbedAt < RECOGNITION_REPROBE_MS) return d;
  recognitionProbedAt = Date.now();
  if (!safe(() => ExpoSpeechRecognitionModule.isRecognitionAvailable(), false)) return d;
  cached = { ...d, recognitionAvailable: true };
  return cached;
}

export const support = {
  voiceFollow: (): Support => voiceFollowSupport(recognitionFacts(), effectiveFlags()),
  captions: (): Support => captionsSupport(recognitionFacts(), effectiveFlags()),
  burnIn: (): Support => burnInSupport(deviceFacts(), effectiveFlags()),
};

/** Microphone ownership for a take (DECISIONS D4), with the device override applied. */
export function audioPlan(voiceFollow: boolean): AudioPlan {
  const d = deviceFacts();
  return voiceFollowAudioPlan({
    voiceFollow,
    os: d.os,
    iosStrategy: effectiveIosVoiceFollowAudio(),
    mediaModuleAvailable: d.mediaModuleAvailable,
  });
}
