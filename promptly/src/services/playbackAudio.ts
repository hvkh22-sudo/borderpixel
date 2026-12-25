/**
 * The iOS audio session for playing a take. The camera (and the speech recognizer) leave it in
 * playAndRecord, expo-video keeps that category as it is, and there iOS plays through the earpiece.
 * The camera and the recognizer set their own category again when they next start.
 */
import { setAudioModeAsync } from 'expo-audio';
import { Platform } from 'react-native';

import { logDiagnostic } from './diagnosticsLog';

let holds = 0;

/**
 * Keeps the session as it is until the returned release is called. The Record screen holds it while
 * mounted: a screen opened over it (a deep link) must not take the microphone from a running take.
 */
export function holdRecordingAudio(): () => void {
  holds++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holds--;
  };
}

/** Call when a screen that plays a take gains focus. Does not wait and never throws. */
export function preparePlaybackAudio(): void {
  if (Platform.OS !== 'ios' || holds > 0) return;
  const failed = (e: unknown) => logDiagnostic('recording', 'playback_audio_failed', e);
  try {
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(failed);
  } catch (e) {
    failed(e);
  }
}
