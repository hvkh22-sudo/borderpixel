/**
 * Android recording audio focus. Without it, music or a podcast from another app keeps playing through
 * a take and is recorded into it (Timed: the camera mic; Voice Follow: the recognizer's audio, which
 * also hears it). Holding transient focus asks other apps to pause until it is abandoned.
 *
 * Android only: on iOS the recording audio session already interrupts other apps. Idempotent (one
 * native request per hold, one abandon per request) and never throws: a take must not fail over focus.
 */
import { Platform } from 'react-native';

import { PromptlyMedia } from './nativeMedia';

let requested = false;
let granted = false;

export const recordingAudioFocus = {
  /** Ask other apps to pause. True when focus is held (always false off Android). */
  request(): boolean {
    if (Platform.OS !== 'android') return false;
    if (requested) return granted;
    requested = true;
    granted = PromptlyMedia.requestRecordingAudioFocus();
    return granted;
  },

  /** Give focus back (other apps may resume). No-op when nothing was requested. */
  abandon(): void {
    if (!requested) return;
    requested = false;
    granted = false;
    PromptlyMedia.abandonRecordingAudioFocus();
  },
};
