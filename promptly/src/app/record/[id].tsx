/**
 * Camera + live teleprompter. The prompter is a normal React Native view
 * layered above the camera preview; the recorder encodes frames from the
 * capture pipeline, so the overlay is not part of the file. This must be
 * verified on each platform (test REC-02 in docs/testing/test-plan.md).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useIsFocused, useLocalSearchParams, useNavigation, useRoute } from 'expo-router';
import { StackActions } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Camera,
  type Constraint,
  useCameraPermission,
  useMicrophonePermission,
  VisionCamera,
} from 'react-native-vision-camera';

import { decorative } from '../../components/a11y';
import { Button } from '../../components/Button';
import { IconButton } from '../../components/IconButton';
import { Text } from '../../components/Text';
import { checkFeature } from '../../features/monetization/entitlements';
import { FirstTakeTip } from '../../features/onboarding/FirstTakeTip';
import { LANDSCAPE_CONTROLS_WIDTH, RECORD_BUTTON_SIZE, recordControlsLayout, STACK_GAP, WPM_CAPTION_MAX_SCALE } from '../../features/recording/controlsLayout';
import { takeFileType } from '../../features/recording/fileType';
import { SafeZoneGuide } from '../../features/recording/SafeZoneGuide';
import { usesSeparateAudio } from '../../features/platform/audioStrategy';
import { targetResolution } from '../../features/recording/presets';
import { isBusy, remainingRecordSeconds } from '../../features/recording/recordingMachine';
import type { SavedTake, TakeOptions } from '../../features/recording/recordingSession';
import { useRecordingSession } from '../../features/recording/useRecordingSession';
import { useTakeVideoOutput } from '../../features/recording/useTakeVideoOutput';
import { canStepFontSize, stepFontSize } from '../../features/teleprompter/fontSizeStep';
import { acceptRecordToggle, mapRemoteKey } from '../../features/teleprompter/remoteKeys';
import { clampWpm, MAX_WPM, MIN_WPM } from '../../features/teleprompter/scrollModel';
import { breakPaceSegment, startPaceTracker, timedSample, trackCursor, voiceSample } from '../../features/teleprompter/speakingRate';
import {
  advanceTimedProgress,
  remainingTakeSeconds,
  startTimedProgress,
  timedProgressAtEnd,
  unknownTimedProgress,
  type TimedProgress,
} from '../../features/teleprompter/takeProgress';
import { Teleprompter, type TeleprompterHandle } from '../../features/teleprompter/Teleprompter';
import { DEFAULT_ALIGNER_CONFIG } from '../../features/voice-follow/aligner';
import { buildWordIndex, countWordsFrom, cumulativeTokenWords, wordsThroughToken } from '../../features/voice-follow/text';
import { useVoiceFollow } from '../../features/voice-follow/useVoiceFollow';
import { useAnnounce } from '../../hooks/useAnnounce';
import { countVoiceFollowTake, markVoiceFollowTake, unmarkVoiceFollowTake } from '../../features/monetization/voiceFollowUsage';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { useScreenOrientation } from '../../hooks/useScreenOrientation';
import { formatClock, t } from '../../localization/i18n';
import { track } from '../../services/analytics';
import { recordingAudioFocus } from '../../services/audioFocus';
import { config } from '../../services/config';
import { getRepositories } from '../../services/db';
import { deviceFacts, support } from '../../services/deviceSupport';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { useDiagnosticsOverrides } from '../../services/diagnosticsOverrides';
import { availableBytes } from '../../services/files';
import { PromptlyMedia } from '../../services/nativeMedia';
import { holdRecordingAudio } from '../../services/playbackAudio';
import { speechPermissionDeniedKey } from '../../services/speechEngine';
import { useAccess } from '../../state/access';
import { useSettings, type ScrollMode } from '../../state/settings';
import { useDurationWpm, useSpeakingRate } from '../../state/speakingRate';
import { palette, radius, spacing } from '../../theme/tokens';

/** How often a ready Voice Follow take re-reads whether Bluetooth audio is connected. */
const BLUETOOTH_RECHECK_MS = 2000;

/** Keeps the Timed speed in settings for Prepare and the next Record (no write when unchanged). */
function persistWpm(wpm: number) {
  if (useSettings.getState().prompter.wpm !== wpm) useSettings.getState().setPrompter({ wpm });
}

export default function RecordScreen() {
  useKeepAwake();
  const { id, mode: modeParam } = useLocalSearchParams<{ id: string; mode?: ScrollMode }>();
  const prompter = useSettings((s) => s.prompter);
  const cameraSettings = useSettings((s) => s.camera);
  const speechLocale = useSettings((s) => s.speechLocale);
  const remoteEnabled = useSettings((s) => s.remoteEnabled);
  const remoteRecordToggle = useSettings((s) => s.remoteRecordToggle);
  const usage = useAccess((s) => s.usage);
  const access = useAccess((s) => s.access);
  const accessLoaded = useAccess((s) => s.loaded);
  const navigation = useNavigation();
  const route = useRoute();

  // The script read for one id. Keyed by id: when the params of this mounted screen change, nothing
  // from the previous id (its text, or "not found" after a stale link) stays while the new one loads.
  const [loaded, setLoaded] = useState<{ id: string; body: string | null } | null>(null);
  const current = loaded?.id === id ? loaded : null;
  const script = current?.body ?? null;
  // Deleted script, stale link or unreadable storage: no recording under a blank prompter.
  const missing = current != null && current.body === null;
  const [cameraKey, setCameraKey] = useState(0);
  // iOS permission gate: a request ended without an answer that closes the gate (see record-permission-back).
  const [permissionAsked, setPermissionAsked] = useState(false);
  const [position, setPosition] = useState(cameraSettings.position);
  const [playing, setPlaying] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [wpm, setWpm] = useState(prompter.wpm);
  const [notice, setNotice] = useState<string | null>(null);
  /** iPadOS keeps the camera off while another app shares the screen: nothing can be recorded. */
  const [cameraHeld, setCameraHeld] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  const [bluetoothHintDismissed, setBluetoothHintDismissed] = useState(false);
  /** Separate audio: the recognizer failed mid-take, so the take records no sound from here on (B82). */
  const [audioStopped, setAudioStopped] = useState(false);
  /** Timed: how far the prompter has scrolled in this take, for the remaining-time readout (B114). */
  const [timedProgress, setTimedProgress] = useState<TimedProgress>(unknownTimedProgress);
  const paceWpm = useDurationWpm();
  const { width: winW, height: winH, fontScale } = useWindowDimensions();
  // Control layout follows the window shape.
  const landscape = winW > winH;
  // The overlay covers every safe-area edge: a sideways phone in split-screen has a window taller
  // than wide with a side cutout or navigation bar, so left / right are not only a landscape matter.
  const insets = useSafeAreaInsets();
  // Side groups that fit beside the record button at any text size (taps on "+" used to stop the take),
  // in the width left inside the side insets.
  const controlsLayout = recordControlsLayout({ width: winW - insets.left - insets.right, fontScale, landscape });
  // The recorded frame follows the device / interface rotation, which in split-screen or split view
  // can differ from the window shape: the rotate hint and the safe-zone guide go by the screen.
  const deviceLandscape = useScreenOrientation() === 'landscape';

  // F5: a saved or deep-linked Voice Follow mode where it cannot run, with no free take left, records
  // with Timed (as Setup does) instead of opening the paywall there or starting Voice Follow anyway.
  const chosenMode: ScrollMode = modeParam ?? prompter.mode;
  const gated = chosenMode === 'voice' && accessLoaded && !checkFeature('voiceFollow', access, usage).allowed;
  // Latched per script: the recognizer is probed again while this screen is open, and its recovery
  // must not turn the fallback back into Voice Follow. Only access (a purchase) lifts it.
  const [timedFallbackFor, setTimedFallbackFor] = useState<string | null>(null);
  const voiceUnsellable = gated && (timedFallbackFor === id || !support.voiceFollow().ok);
  if (voiceUnsellable && timedFallbackFor !== id) setTimedFallbackFor(id);
  // The mode of the take in progress, held from the Record press until the screen is ready again.
  const [takeMode, setTakeMode] = useState<ScrollMode | null>(null);
  const mode: ScrollMode = takeMode ?? (voiceUnsellable ? 'timed' : chosenMode);
  const voice = mode === 'voice';
  // Android (and iOS with the 'separate' strategy): the recognizer owns the microphone; the camera
  // records video only and audio is muxed afterwards (DECISIONS D4, docs/architecture/technical-feasibility.md).
  const iosVfAudio = useDiagnosticsOverrides((s) => s.iosVoiceFollowAudio) ?? config.iosVoiceFollowAudio;
  const separateAudio = usesSeparateAudio({
    voiceFollow: voice,
    os: deviceFacts().os,
    iosStrategy: iosVfAudio,
    mediaModuleAvailable: PromptlyMedia.isAvailable(),
  });

  // The camera owns the audio session while this screen is mounted.
  useEffect(() => holdRecordingAudio(), []);

  const camPerm = useCameraPermission();
  const micPerm = useMicrophonePermission();
  const videoOutput = useTakeVideoOutput(cameraKey, {
    // Stable constants (portrait = CommonResolutions.FHD_16_9 / HD_16_9, landscape = swapped) so the
    // output is never recreated mid-take when the phone rotates.
    targetResolution: targetResolution(cameraSettings.orientation, cameraSettings.resolution),
    enableAudio: !separateAudio,
    fileType: takeFileType(deviceFacts().os),
  });

  // Constraints are listed by priority. <Camera> adds its own preview output before ours and appends
  // one resolution bias per output AFTER these, so without an explicit bias the preview's ("at least
  // the screen size") outranked the video's on iOS: 720p recorded 1080p on most iPhones and 1080p
  // recorded 4K on a 13-inch iPad Pro. The video's bias comes first so the Quality setting decides
  // the format. Then the frame rate: iPhone 720p and 1080p formats run at 60 fps, and the fps penalty
  // (in frames per second) outweighs the resolution one (a log of the pixel ratio), so a device whose
  // 60 fps format has another size still records 60 fps rather than silently dropping to 30; where
  // no format reaches 60, VisionCamera falls back to the closest supported rate. Android (CameraX)
  // resolves the frame rate separately and sizes outputs from their targetResolution, so the order
  // does not change its selection.
  const constraints = useMemo<Constraint[]>(
    () => [{ resolutionBias: videoOutput }, { fps: cameraSettings.fps }],
    [videoOutput, cameraSettings.fps],
  );

  const startedAtRef = useRef(0);
  const prompterRef = useRef<TeleprompterHandle>(null);
  const vf = useVoiceFollow(script ?? '');
  // Built once per script: the words left during a Voice Follow take are read on every render.
  const wordIndex = useMemo(() => buildWordIndex(script ?? ''), [script]);
  const scriptWords = useMemo(() => countWordsFrom(wordIndex, 0), [wordIndex]);
  // The Voice Follow cursor counts tokens (one per character in Chinese or Japanese, one per letter in
  // Thai): the learned pace reads it as words in the unit durations and Timed speeds use.
  const tokenWords = useMemo(() => cumulativeTokenWords(script ?? ''), [script]);

  // Speaking-rate measurement (refs only: nothing here re-renders the camera screen).
  // Replaced at every take start, with the script's cursor-to-words converter.
  const paceRef = useRef(startPaceTracker());
  const playedMsRef = useRef(0);
  const playSinceRef = useRef(0);
  const timedEndMsRef = useRef<number | null>(null);
  const manualScrollRef = useRef(false);
  /** The prompter left the top before the take started (played, dragged, tapped or nudged). */
  const movedBeforeTakeRef = useRef(false);
  /** A take started and has not ended yet (saved, failed or aborted): the refs above describe it. */
  const takeStartedRef = useRef(false);

  // Recording lifecycle (races, interruptions, salvage) lives in RecordingSession; the screen
  // only maps UI and camera events onto it. UI callbacks never fire after unmount.
  const { session, state } = useRecordingSession(videoOutput, {
    onRecordingStarted: (at) => {
      startedAtRef.current = at;
      takeStartedRef.current = true;
      paceRef.current = startPaceTracker((cursor) => wordsThroughToken(tokenWords, cursor));
      playedMsRef.current = 0;
      timedEndMsRef.current = null;
      // A take that starts mid-script would teach a too-fast pace (whole script, part of the time).
      manualScrollRef.current = movedBeforeTakeRef.current;
      setElapsed(0);
      setAudioStopped(false);
      setTimedProgress(startTimedProgress(!movedBeforeTakeRef.current));
      track({ name: 'recording_started', mode });
      if (mode === 'timed') setPlaying(true);
    },
    onVoiceFollowStarted: async (key) => {
      // Read at the moment of use: purchases may have loaded since this screen rendered.
      if (useAccess.getState().access.isPro) return;
      await markVoiceFollowTake((await getRepositories()).kv, key);
      return true;
    },
    // The recognizer failed before hearing anything (e.g. no model for the speech language), or
    // nothing was saved: no free take is used.
    onVoiceFollowRefund: async (key) => unmarkVoiceFollowTake((await getRepositories()).kv, key),
    onVoiceFollowTakeSaved: async (key) => {
      const used = await countVoiceFollowTake((await getRepositories()).kv, key);
      if (used !== null) useAccess.getState().setUsage({ voiceFollowSessionsUsed: used });
    },
    onVoiceFollowFailed: ({ audioStopped: lost }) => {
      // Shared audio: the camera keeps its own sound and the Voice Follow status already says it stopped.
      if (lost) setAudioStopped(true);
    },
    onTakeCompleted: (durationMs) => track({ name: 'recording_completed', mode, durationSec: Math.round(durationMs / 1000) }),
    onFailure: (code) => {
      // A failed take must not leave the timed prompter scrolling over an idle camera.
      endUnsavedTake();
      track({ name: 'recording_failed', code });
    },
    onTakeSaved: (take) => onTakeSaved(take),
    // Stopped before anything was recorded: nothing to open, so stop the timed prompter here.
    onTakeAborted: () => endUnsavedTake(),
  });
  const dispatch = session.dispatch;
  if (takeMode !== null && state.status === 'ready') setTakeMode(null);
  const isRecording = state.status === 'recording';
  const playedNow = () => playedMsRef.current + (playSinceRef.current ? Date.now() - playSinceRef.current : 0);
  /**
   * A take ended with nothing to open (failed or aborted). The prompter stays where the take left it
   * (Retry does not move it), so a take that had scrolled leaves the next one starting mid-script:
   * no time left counted from the top, and no pace learned from it. Read before playing stops.
   */
  const endUnsavedTake = () => {
    if (takeStartedRef.current && (playedNow() > 0 || manualScrollRef.current || timedEndMsRef.current != null)) {
      movedBeforeTakeRef.current = true;
    }
    takeStartedRef.current = false;
    setPlaying(false);
  };
  const markManualJump = () => {
    if (!isRecording) {
      movedBeforeTakeRef.current = true;
      return;
    }
    manualScrollRef.current = true;
    paceRef.current = breakPaceSegment(paceRef.current);
    // The prompter's position is no longer known: the remaining-time readout stops guessing.
    setTimedProgress(unknownTimedProgress());
  };
  /** The prompter went back to the top: Restart, or Timed play from the end of the script. */
  const markRestarted = () => {
    markManualJump();
    // Back at the top: the remaining time is known again.
    setTimedProgress(startTimedProgress(true));
    // Back at the top only if it stays there: a restart does not stop a playing preview.
    if (!isRecording && !(playing && !isBusy(state.status))) movedBeforeTakeRef.current = false;
  };

  // Voice Follow: the snapshot only changes when the cursor/status changes, so this is cheap.
  const vfCursor = vf.snapshot.cursor;
  const vfJumped = vf.snapshot.jumped;
  const lastSeenCursorRef = useRef<number | null>(null);
  useEffect(() => {
    if (!(voice && isRecording)) {
      lastSeenCursorRef.current = null;
      return;
    }
    const seen = lastSeenCursorRef.current;
    lastSeenCursorRef.current = vfCursor;
    // The speaker skipped a section: the words jumped over were not read. A jump and the next advance
    // can reach the screen in one render (only the advance's snapshot, jumped=false), so a forward move
    // past the aligner's jump threshold counts as a jump too. One advance may exceed it when several
    // new words arrive at once (step limit = threshold + new words - 1); breaking the segment then
    // only drops that stretch's words and time together, so the learned pace is not biased.
    const skipped = seen != null && seen >= 0 && vfCursor - seen > DEFAULT_ALIGNER_CONFIG.jumpThreshold;
    if (vfJumped || skipped) paceRef.current = breakPaceSegment(paceRef.current);
    paceRef.current = trackCursor(paceRef.current, vfCursor, Date.now());
  }, [voice, isRecording, vfCursor, vfJumped]);

  // A recognizer error during the take: the session flags it (never stops the take) and says so.
  const vfFailed = voice && isRecording && vf.snapshot.status === 'error';
  useEffect(() => {
    if (vfFailed) session.voiceFollowFailed();
  }, [vfFailed, session]);

  // A speed changed during a take is kept for the next one (written when the take ends, not per tap).
  // Only a speed this screen changed and has not written yet is written: a speed changed elsewhere
  // (Reset teleprompter or Delete all in a screen opened over Record) is not overwritten.
  const wpmRef = useRef(wpm);
  const wpmDirtyRef = useRef(false);
  const wasRecordingRef = useRef(false);
  useEffect(() => {
    if (isRecording) {
      wasRecordingRef.current = true;
      return;
    }
    if (!wasRecordingRef.current) return;
    wasRecordingRef.current = false;
    if (wpmDirtyRef.current) persistWpm(wpm);
    wpmDirtyRef.current = false;
  }, [isRecording, wpm]);
  // Outside a take a speed change is kept right away: leaving with Close / Back before any take
  // otherwise lost it (Prepare and the next Record showed the old speed). A change not written yet
  // (during a take) is also kept when the screen unmounts.
  const changeWpm = (delta: number) => {
    const next = clampWpm(wpmRef.current + delta);
    wpmRef.current = next;
    setWpm(next);
    if (isRecording) wpmDirtyRef.current = true;
    else persistWpm(next);
  };
  useEffect(
    () => () => {
      if (wpmDirtyRef.current) persistWpm(wpmRef.current);
    },
    [],
  );
  // Outside a take, follow the stored speed when another screen changes it (read from the store: the
  // take-end write above lands in the same commit).
  const storedWpm = prompter.wpm;
  useEffect(() => {
    if (isRecording || wpmDirtyRef.current) return;
    const stored = useSettings.getState().prompter.wpm;
    wpmRef.current = stored;
    setWpm(stored);
  }, [storedWpm, isRecording]);

  // Timed: time actually spent scrolling (pauses excluded).
  useEffect(() => {
    if (playing && !isBusy(state.status)) movedBeforeTakeRef.current = true;
    if (!(playing && isRecording)) return;
    playSinceRef.current = Date.now();
    return () => {
      playedMsRef.current += Date.now() - playSinceRef.current;
      playSinceRef.current = 0;
    };
  }, [playing, isRecording, state.status]);

  useEffect(() => {
    let alive = true;
    void getRepositories()
      .then(async (r) => {
        const s = await r.scripts.get(id);
        if (!alive) return;
        setLoaded({ id, body: s ? s.body : null });
      })
      .catch((e: unknown) => {
        logDiagnostic('storage', 'record_script_load_failed', e);
        if (alive) setLoaded({ id, body: null });
      });
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (camPerm.hasPermission && micPerm.hasPermission) session.prepare();
  }, [camPerm.hasPermission, micPerm.hasPermission, session]);

  // Recording timer (1 Hz is enough for the label; no per-frame renders).
  useEffect(() => {
    if (state.status !== 'recording') return;
    const iv = setInterval(() => setElapsed(Date.now() - startedAtRef.current), 500);
    return () => clearInterval(iv);
  }, [state.status]);

  // Timed: integrate the scroll speed while the prompter plays (speed changes and pauses included).
  useEffect(() => {
    if (!(mode === 'timed' && playing && isRecording)) return;
    let last = Date.now();
    const step = () => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      setTimedProgress((p) => advanceTimedProgress(p, dt, wpm, scriptWords));
    };
    const iv = setInterval(step, 500);
    return () => {
      clearInterval(iv);
      step();
    };
  }, [mode, playing, isRecording, wpm, scriptWords]);

  const onTakeSaved = (take: SavedTake) => {
    setPlaying(false);
    // Learn the creator's pace from completed takes only (best effort, after the take is safe).
    if (!take.salvaged) {
      const now = Date.now();
      const sample = voice
        ? voiceSample(paceRef.current, now)
        : mode === 'timed'
          ? timedSample(
              { scriptWords, playedMs: timedEndMsRef.current ?? 0, reachedEnd: timedEndMsRef.current != null, manualScroll: manualScrollRef.current },
              now,
            )
          : null;
      if (sample) void useSpeakingRate.getState().record(sample);
    }
    if (navigation.isFocused()) {
      const query = [take.audioMergeFailed ? 'audioIssue=1' : null, take.notice ? `notice=${take.notice}` : null].filter(Boolean).join('&');
      router.replace(`/take/${take.recordingId}${query ? `?${query}` : ''}`);
      return;
    }
    // Another screen covers Record (a deep link opened it while the take was saving): router.replace
    // would replace that screen and leave Record mounted under the take. Replace Record's own route
    // instead, so the other screen stays on top and the take is under it.
    const params: Record<string, string> = { id: take.recordingId };
    if (take.audioMergeFailed) params.audioIssue = '1';
    if (take.notice) params.notice = take.notice;
    navigation.dispatch({ ...StackActions.replace('take/[id]', params), source: route.key, target: navigation.getState()?.key });
  };

  const takeOptions = (): TakeOptions => ({
    scriptId: id,
    separateAudio,
    voiceFollow: voice
      ? {
          start: (take) =>
            vf.start({
              locale: speechLocale,
              persistAudio: separateAudio,
              audioFilePrefix: separateAudio ? take?.audioFilePrefix : undefined,
              recordingStartedAt: take?.recordingStartedAt,
            }),
          stop: vf.stop,
          collectedAudio: vf.collectedAudio,
          stoppedEarly: vf.stoppedEarly,
          failedBeforeSpeech: vf.failedBeforeSpeech,
        }
      : null,
  });
  const beginRecording = () => session.start(takeOptions());
  const stopRecording = () => session.stop();

  // Countdown → start. Tap during countdown cancels.
  useEffect(() => {
    if (state.status !== 'countdown') return;
    const tmo = setTimeout(() => {
      if (countdown <= 1) {
        setCountdown(0);
        void beginRecording();
      } else {
        setCountdown(countdown - 1);
      }
    }, 1000);
    return () => clearTimeout(tmo);
    // beginRecording reads the latest options when the timer fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, countdown]);

  // Android only (on iOS the recognizer's audio session leaves Bluetooth mics out, see speechEngine).
  // Voice Follow with Bluetooth audio connected: the recognizer may hear the headset mic (lag, missed
  // words). While a Voice Follow take is ready to start, re-read on every return to 'active' (also from
  // 'inactive': Control Center never backgrounds the app) and on a light interval, so connecting or
  // disconnecting headphones on this screen updates the hint. Never polled during a countdown or take.
  const [bluetoothAudio, setBluetoothAudio] = useState(false);
  const bluetoothRecheckRef = useRef<(() => void) | null>(null);
  const watchBluetooth = Platform.OS === 'android' && voice && appActive && state.status === 'ready';
  useEffect(() => {
    if (!watchBluetooth) return;
    // A synchronous, read-only native query (audio route / device list): cheap at this interval.
    const recheck = () => setBluetoothAudio(PromptlyMedia.bluetoothAudioConnected() === true);
    recheck();
    bluetoothRecheckRef.current = recheck;
    const timer = setInterval(recheck, BLUETOOTH_RECHECK_MS);
    return () => {
      clearInterval(timer);
      bluetoothRecheckRef.current = null;
    };
  }, [watchBluetooth]);

  // Leaving the app stops the take cleanly so the file is finalized (and cancels a countdown).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      // 'inactive' (Control Center, incoming-call banner) keeps recording; background stops cleanly.
      setAppActive(s !== 'background');
      if (s === 'background') session.interrupt();
      if (s === 'active') bluetoothRecheckRef.current?.();
    });
    return () => sub.remove();
  }, [session]);

  // Android: other apps' music or podcasts kept playing through a take and were recorded into it.
  // Transient audio focus pauses them from the countdown (so the take starts quiet) until the recorder
  // and recognizer stop; a failure, the background or leaving the screen gives it back. The service
  // is a no-op on iOS, whose recording audio session already interrupts other apps.
  const holdAudioFocus =
    appActive && (state.status === 'countdown' || state.status === 'starting' || state.status === 'recording' || state.status === 'stopping');
  useEffect(() => {
    if (!holdAudioFocus) return;
    recordingAudioFocus.request();
    return () => recordingAudioFocus.abandon();
  }, [holdAudioFocus]);

  // Screen-reader status. Start is announced on both platforms (the timer is not a live region:
  // it ticks twice a second); the rest uses live regions on Android and announcements on iOS.
  const stoppingTake = state.status === 'stopping' || state.status === 'finalizing';
  // Speech recognition (or, on Android, the recognizer's microphone) was refused: say which and offer Settings.
  const vfPermissionDenied = voice && vf.snapshot.status === 'error' && vf.snapshot.error === 'not-allowed';
  const vfMessage =
    !voice || vf.snapshot.status === 'idle'
      ? null
      : vf.snapshot.status === 'speaking' || vf.snapshot.status === 'finished'
        ? t('record.voiceSpeaking')
        : vf.snapshot.status === 'lost'
          ? t('record.voiceLost')
          : vfPermissionDenied
            ? t(speechPermissionDeniedKey('voiceFollow'))
            : vf.snapshot.status === 'error' && vf.snapshot.error === 'language-not-supported'
              ? // The recognizer has no model for the speech language (iOS: not an exact supported locale).
                t('record.voiceLanguage', { settings: t('settings.title'), speechLanguage: t('settings.speechLanguage') })
              : vf.snapshot.status === 'error' && vf.snapshot.error === 'service-not-allowed' && Platform.OS === 'ios'
                ? // Siri/Dictation off or restricted, or on-device assets missing (Android: a permission code instead).
                  t('record.voiceServiceNotAllowed')
                : vf.snapshot.status === 'error'
                  ? t('record.voiceError')
                  : t('record.voiceListening');
  const noticeMessage =
    notice || state.status === 'recoverableFailure' || state.status === 'unrecoverableFailure'
      ? state.error === 'low_storage'
        ? t('record.lowStorage')
        : state.error === 'camera_unavailable'
          ? t('record.noCamera')
          : notice ?? (state.partialFilePath ? t('record.failedRecovered') : t('record.failed'))
      : null;
  useAnnounce(state.status === 'recording' ? t('record.recording') : null, 'all');
  useAnnounce(stoppingTake ? `${t('a11y.recordingStopped')}. ${t('record.finalizing')}` : null);
  useAnnounce(state.status === 'countdown' && countdown > 0 ? String(countdown) : null);
  useAnnounce(vfMessage);
  useAnnounce(noticeMessage);
  const audioStoppedMessage = audioStopped && (isRecording || stoppingTake) ? t('record.voiceAudioStopped') : null;
  useAnnounce(audioStoppedMessage);
  const showBluetoothHint = voice && bluetoothAudio && !bluetoothHintDismissed && state.status === 'ready' && !noticeMessage;
  useAnnounce(showBluetoothHint ? t('record.bluetoothHint') : null);

  // One paywall per tap: a double tap on Record would otherwise push it twice.
  const once = useSingleFlight();
  const openPaywall = once(() => {
    track({ name: 'voice_follow_gate_hit', screen: 'record' });
    router.push('/paywall?trigger=voiceFollow');
  }, 'open_paywall');

  const onRecordPress = () => {
    if (state.status === 'recording' || state.status === 'starting') return void stopRecording();
    if (state.status === 'countdown') return dispatch({ type: 'CANCEL_COUNTDOWN' });
    if (state.status !== 'ready' || cameraHeld) return;
    // Voice Follow is built from the script; starting before it loads would restart it mid-take.
    if (script === null) return;
    // Purchases not loaded yet: the answer is unknown, so a paying user is never sent to the paywall.
    if (voice && useAccess.getState().loaded && !checkFeature('voiceFollow', useAccess.getState().access, usage).allowed) {
      openPaywall();
      return;
    }
    setTakeMode(mode);
    if (prompter.countdownSec > 0) {
      setCountdown(prompter.countdownSec);
      dispatch({ type: 'START_COUNTDOWN' });
    } else {
      void beginRecording();
    }
  };

  // Bluetooth page-turner / keyboard (docs/architecture/remote-control.md). The handler ref
  // is refreshed after every render, so the native subscription only changes with the setting.
  const remoteHandlerRef = useRef<(key: string, repeat: boolean) => void>(() => {});
  const lastRemoteToggleRef = useRef<number | null>(null);
  useEffect(() => {
    remoteHandlerRef.current = (key, repeat) => {
      const action = mapRemoteKey({ key, repeat }, { mode, recordToggle: remoteRecordToggle });
      if (action.type === 'nudge') {
        markManualJump();
        prompterRef.current?.nudgeLines(action.lines);
      } else if (action.type === 'togglePlay') {
        setPlaying((p) => !p);
      } else if (action.type === 'toggleRecord') {
        const now = Date.now();
        if (!acceptRecordToggle(lastRemoteToggleRef.current, now)) return;
        lastRemoteToggleRef.current = now;
        onRecordPress();
      }
    };
  });
  // Not while another screen (the paywall) is on top: keys would act on the hidden prompter.
  const focused = useIsFocused();
  useEffect(() => {
    if (!remoteEnabled || !appActive || !focused) return;
    return PromptlyMedia.listenRemoteKeys((e) => remoteHandlerRef.current(e.key, e.repeat));
  }, [remoteEnabled, appActive, focused]);
  // Every state of this screen is black (camera, permission gate, not-found), but the root layout's
  // status bar follows the app theme: in Light appearance its dark clock and battery vanished here.
  // React Native's StatusBar keeps a stack in mount order (the latest wins) and pops this entry on
  // unmount, so the theme style comes back on leaving. Only while focused: the screen stays mounted
  // under the paywall, which sets its own style (ModalStatusBar). (Not the Stack's statusBarStyle
  // option: that needs view-controller-based status bar appearance on iOS, which the root
  // expo-status-bar does not use.)
  const lightStatusBar = focused ? <StatusBar style="light" /> : null;

  const close = () => {
    // Nothing is recorded yet: leaving cancels the countdown (the stop alert's Stop did nothing here,
    // and the take then started anyway).
    if (state.status === 'countdown') {
      dispatch({ type: 'CANCEL_COUNTDOWN' });
      router.back();
      return;
    }
    // The take is already being saved: there is nothing left to stop, and leaving now would unmount
    // the screen mid-save. The 'saving' line is on screen; ignore the request.
    if (state.status === 'stopping' || state.status === 'finalizing') return;
    if (isBusy(state.status)) {
      Alert.alert(t('record.discardTitle'), undefined, [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('record.stop'), onPress: () => void stopRecording() },
      ]);
      return;
    }
    router.back();
  };
  // Android's back button must not leave mid-take: it goes through close() (stop and save), so the
  // camera, recognizer and its audio files are finished before the screen unmounts.
  const backRef = useRef(close);
  useEffect(() => {
    backRef.current = close;
  });
  const busyNow = isBusy(state.status);
  useEffect(() => {
    if (!busyNow) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backRef.current();
      return true;
    });
    return () => sub.remove();
  }, [busyNow]);

  // ---------- Script not found ----------
  if (missing) {
    return (
      <SafeAreaView style={styles.permission}>
        {lightStatusBar}
        <Text color="#fff" center accessibilityLiveRegion="polite">
          {t('errors.notFound')}
        </Text>
        <Button testID="record-not-found-back" label={t('common.back')} variant="secondary" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  // ---------- Permission gate ----------
  if (!camPerm.hasPermission || !micPerm.hasPermission) {
    // Blocked only when a permission that is still missing can no longer be asked for in-app.
    // (VisionCamera's canRequestPermission is false once granted, so a granted one must not count.)
    const blocked = (!camPerm.hasPermission && !camPerm.canRequestPermission) || (!micPerm.hasPermission && !micPerm.canRequestPermission);
    // Say which one is missing: after granting one, a body asking for both reads as if nothing happened.
    const missingPerm = camPerm.hasPermission ? 'Mic' : micPerm.hasPermission ? 'Camera' : '';
    return (
      <SafeAreaView style={styles.permission}>
        {lightStatusBar}
        <Ionicons {...decorative} name="videocam-outline" size={44} color={palette.violet300} />
        <Text variant="title" color="#fff" center accessibilityRole="header">
          {t(`record.permissionTitle${missingPerm}`)}
        </Text>
        <Text color={palette.ink200} center>
          {t(`record.permissionBody${missingPerm}`)}
        </Text>
        <Button
          testID="record-permission-allow"
          label={blocked ? t('record.permissionSettings') : t('common.continue')}
          onPress={async () => {
            // iOS: a denial is final until the user changes it in Settings.
            if (blocked && Platform.OS !== 'android') return void Linking.openSettings();
            // Android: VisionCamera guesses "blocked" from shouldShowRequestPermissionRationale and caches
            // it, which is also true after "Ask every time" in Settings or a dismissed first dialog
            // (Android 11+), when the OS would still show the dialog. Ask first; Settings only if still denied.
            // A request that throws (no Activity) counts as not granted, so a blocked gate still opens Settings.
            // permission_result is only for a dialog the OS showed. A truly blocked permission answers
            // denied with no dialog, so a denial counts only when the permission was requestable before,
            // or is requestable after: VisionCamera reads 'not-determined' after a denial only when
            // shouldShowRequestPermissionRationale is true, which Android sets only once the user denied
            // a shown dialog. A request answered without a dialog leaves it 'denied'.
            const ask = async (p: typeof camPerm, kind: 'camera' | 'microphone') => {
              const r = await p.requestPermission().catch(() => null);
              if (r === null) return false;
              const after = kind === 'camera' ? VisionCamera.cameraPermissionStatus : VisionCamera.microphonePermissionStatus;
              if (p.canRequestPermission || r || after === 'not-determined') track({ name: 'permission_result', permission: kind, granted: r });
              return r;
            };
            const cam = camPerm.hasPermission || (await ask(camPerm, 'camera'));
            const mic = micPerm.hasPermission || (cam && (await ask(micPerm, 'microphone')));
            if (blocked && !(cam && mic)) void Linking.openSettings();
            setPermissionAsked(true);
          }}
        />
        {/* App Review guideline 5.1.1(iv): on iOS a screen shown before the system prompt must lead to it, so
            Back appears only once the prompt cannot come (blocked) or was already asked for.
            Secondary, not ghost: the gate is black in every theme, and a ghost label takes the theme's
            primaryText (violet600 in Light, 3.4:1 on black). Secondary draws its own readable fill. */}
        {(Platform.OS !== 'ios' || blocked || permissionAsked) && (
          <Button testID="record-permission-back" label={t('common.back')} variant="secondary" onPress={() => router.back()} />
        )}
      </SafeAreaView>
    );
  }

  const recording = state.status === 'recording';
  // States where a press on the record button does something (onRecordPress ignores the rest).
  const canPress = (state.status === 'ready' && !cameraHeld) || state.status === 'countdown' || state.status === 'starting' || recording;
  // While the take stops and saves, the button keeps its Stop look and says what is happening.
  const showStop = recording || stoppingTake;
  const vfStatus = vf.snapshot.status;
  // Overlay only (a normal view above the preview), never drawn into the video.
  // Voice Follow that stopped mid-take no longer knows where the speaker is.
  const remainingSec = !recording || (voice && vfStatus === 'error')
    ? null
    : remainingTakeSeconds(
        voice
          ? { mode: 'voice', script: script ?? '', charOffset: vf.snapshot.charOffset, wpm: paceWpm, index: wordIndex }
          : mode === 'timed'
            ? { mode: 'timed', totalWords: scriptWords, progress: timedProgress, wpm }
            : { mode: 'manual' },
      );
  const canEditTextSize = script != null && !isBusy(state.status);
  const changeTextSize = (direction: 1 | -1) => useSettings.getState().setPrompter({ fontSize: stepFontSize(prompter.fontSize, direction) });
  // Same limit and reserve as the take itself. A take start() would refuse (0 s) says to free up
  // space; any take it allows shows at least "about 1 minute". Unknown free space is Infinity: no banner.
  const lowStorageSec = remainingRecordSeconds(availableBytes(), { separateAudio });
  const lowStorageMin = lowStorageSec > 0 ? Math.max(1, Math.floor(lowStorageSec / 60)) : 0;
  // The file follows the screen orientation; nudge when it differs from the chosen frame.
  const rotateHint =
    !isBusy(state.status) && cameraSettings.orientation === 'landscape' && !deviceLandscape
      ? t('record.rotateLandscape')
      : !isBusy(state.status) && cameraSettings.orientation === 'portrait' && deviceLandscape
        ? t('record.rotatePortrait')
        : null;
  // The buttons carry the speed as their value: screen readers read it on focus and after a tap, with
  // no spoken announcement that would go into the take. At a limit the button is disabled, not silent.
  const speedA11yValue = { text: t('prepare.wpm', { n: wpm }) };
  const speedValue = (
    <Text
      testID="record-wpm"
      variant="caption"
      color="#fff"
      center
      maxFontSizeMultiplier={WPM_CAPTION_MAX_SCALE}
      style={[styles.tabular, { minWidth: controlsLayout.captionWidth }]}
      accessibilityLabel={speedA11yValue.text}
    >
      {wpm}
    </Text>
  );
  const footnote =
    state.status === 'finalizing' || state.status === 'stopping' ? (
      <View testID="record-footnote" style={styles.scrim}>
        <Text testID="record-finalizing" variant="caption" color="#fff" center accessibilityLiveRegion="polite">
          {t('record.finalizing')}
        </Text>
      </View>
    ) : (
      <View testID="record-footnote" style={styles.scrim}>
        <Text variant="caption" color={palette.ink200} center>
          {rotateHint ?? t('record.overlayNote')}
        </Text>
      </View>
    );

  return (
    <View style={styles.root}>
      {lightStatusBar}
      <Camera
        key={cameraKey}
        style={StyleSheet.absoluteFill}
        // Off while another screen covers Record (a deep link, the paywall), except during a take:
        // a take keeps recording until it is stopped and saved.
        isActive={appActive && (focused || isBusy(state.status))}
        device={position}
        outputs={[videoOutput]}
        constraints={constraints}
        // Output orientation follows the UI (what the creator sees), not the raw sensor: with rotation
        // lock on, a vertical take stays vertical even if the phone tilts. Device test REC-07.
        orientationSource="interface"
        onStarted={() => {
          // Also here, not only in onInterruptionEnded: after the background the session was stopped by
          // us, and iOS may start it again without reporting the end of the interruption.
          setNotice(null);
          setCameraHeld(false);
          session.cameraStarted();
        }}
        onStopped={() => session.cameraStopped()}
        onError={(e) => {
          if (__DEV__) console.warn('camera error', e);
          // During a take: stop and keep the file. Otherwise: camera unavailable.
          session.cameraError();
        }}
        onInterruptionStarted={(reason) => {
          // Read before interrupt(): it cancels the countdown and stops the take.
          const takeActive = session.hasActiveTake || session.getState().status === 'countdown';
          // iPad Split View, Slide Over or Stage Manager: the camera stays off until Camfident is the only
          // app on screen. Say so, with or without a take (the review screen says the take was cut short).
          if (reason === 'video-device-not-available-with-multiple-foreground-apps') {
            setNotice(t('record.cameraNeedsFullScreen'));
            setCameraHeld(true);
          } else if (takeActive) setNotice(t('record.interrupted'));
          // Any reason: stop a running take cleanly and keep it, or cancel the countdown.
          session.interrupt();
        }}
        onInterruptionEnded={() => {
          setNotice(null);
          setCameraHeld(false);
        }}
      />
      {cameraSettings.safeZoneGuide && cameraSettings.orientation === 'portrait' && !deviceLandscape ? <SafeZoneGuide /> : null}

      <SafeAreaView
        style={[styles.overlay, landscape && styles.overlayLandscape]}
        edges={['top', 'bottom', 'left', 'right']}
      >
        <View style={styles.main}>
          {/* Top bar */}
          <View style={styles.topBar}>
            <IconButton testID="record-close" icon="close" label={t('record.close')} color="#fff" background="rgba(0,0,0,0.35)" onPress={close} />
            <View style={styles.center}>
              {recording ? (
                <View testID="record-timer" style={styles.recPill} accessible accessibilityLabel={`${t('record.recording')} ${formatClock(elapsed)}`}>
                  <View style={styles.recDot} {...decorative} />
                  <Text variant="callout" color="#fff" style={styles.tabular}>
                    {formatClock(elapsed)}
                  </Text>
                </View>
              ) : null}
              {remainingSec != null ? (
                <View testID="record-remaining" style={styles.scrim}>
                  <Text variant="caption" color={palette.ink100} center style={styles.tabular}>
                    {t('record.remaining', { time: formatClock(remainingSec * 1000) })}
                  </Text>
                </View>
              ) : null}
              {canEditTextSize ? (
                <View style={styles.textSize}>
                  <IconButton
                    testID="record-text-smaller"
                    icon="text"
                    size={15}
                    label={t('record.textSmaller')}
                    color="#fff"
                    background="rgba(0,0,0,0.35)"
                    disabled={!canStepFontSize(prompter.fontSize, -1)}
                    onPress={() => changeTextSize(-1)}
                  />
                  <IconButton
                    testID="record-text-larger"
                    icon="text"
                    size={26}
                    label={t('record.textLarger')}
                    color="#fff"
                    background="rgba(0,0,0,0.35)"
                    disabled={!canStepFontSize(prompter.fontSize, 1)}
                    onPress={() => changeTextSize(1)}
                  />
                </View>
              ) : null}
              {vfMessage && !vfPermissionDenied ? (
                <View testID="record-vf-status" style={styles.scrim}>
                  <Text variant="caption" center color={vfStatus === 'error' || vfStatus === 'lost' ? palette.amber500 : palette.ink100} accessibilityLiveRegion="polite">
                    {vfMessage}
                  </Text>
                </View>
              ) : null}
            </View>
            <IconButton
              testID="record-flip"
              icon="camera-reverse-outline"
              label={t('record.flip')}
              color="#fff"
              background="rgba(0,0,0,0.35)"
              disabled={isBusy(state.status)}
              onPress={() => {
                // Saved at once, like the text size: Retake and the next visit open on this side too.
                const next = position === 'front' ? 'back' : 'front';
                setPosition(next);
                useSettings.getState().setCamera({ position: next });
              }}
            />
          </View>

          {/* Prompter: top part of the screen, nearest the front camera. */}
          <View style={styles.prompter}>
            {script != null ? (
              <Teleprompter
                ref={prompterRef}
                script={script}
                settings={{ ...prompter, wpm }}
                mode={mode}
                playing={playing && (state.status === 'recording' || !isBusy(state.status))}
                followCharOffset={voice ? vf.snapshot.charOffset : null}
                highlightCharOffset={voice ? vf.snapshot.charOffset : 0}
                onTapChar={(c) => {
                  markManualJump();
                  if (voice) vf.resync(c);
                  prompterRef.current?.jumpToChar(c);
                }}
                onUserScroll={(c) => {
                  // A dragged take does not teach a speaking rate (timedSample drops it).
                  markManualJump();
                  // Voice Follow: a drag is a manual override like a tap. Without the resync the
                  // follow target stays the old position and the next re-layout scrolls back to it.
                  if (voice && c != null) vf.resync(c);
                }}
                onEnd={() => {
                  if (isRecording && timedEndMsRef.current == null) timedEndMsRef.current = playedNow();
                  if (isRecording) setTimedProgress(timedProgressAtEnd(scriptWords));
                  setPlaying(false);
                }}
                onRestartFromEnd={() => {
                  // Called as playing starts, before this screen's own effects: nothing of the
                  // take has scrolled yet only when the take itself just started. That take
                  // starts from the top after all, so it is a whole take (time left, pace).
                  if (isRecording && playedNow() === 0) {
                    timedEndMsRef.current = null;
                    manualScrollRef.current = false;
                    setTimedProgress(startTimedProgress(true));
                  } else {
                    markRestarted();
                  }
                }}
              />
            ) : null}
            {script != null ? <FirstTakeTip /> : null}
          </View>

          {showBluetoothHint ? (
            <View testID="record-bluetooth-hint" style={styles.notice}>
              <Text variant="callout" color="#fff" center>
                {t('record.bluetoothHint')}
              </Text>
              <Button testID="record-bluetooth-hint-dismiss" label={t('common.gotIt')} variant="secondary" onPress={() => setBluetoothHintDismissed(true)} />
            </View>
          ) : null}

          {vfPermissionDenied ? (
            <View testID="record-vf-permission" style={styles.notice}>
              <Text variant="callout" color="#fff" center accessibilityLiveRegion="polite">
                {vfMessage}
              </Text>
              <Button
                testID="record-vf-permission-settings"
                label={t('common.openSettings')}
                variant="secondary"
                onPress={() => void Linking.openSettings()}
              />
            </View>
          ) : null}

          {audioStoppedMessage ? (
            <View testID="record-vf-audio-stopped" style={styles.notice}>
              <Text variant="callout" color="#fff" center accessibilityLiveRegion="assertive">
                {audioStoppedMessage}
              </Text>
            </View>
          ) : null}

          {noticeMessage ? (
            <View testID="record-notice" style={styles.notice}>
              <Text variant="callout" color="#fff" center accessibilityLiveRegion="assertive">
                {noticeMessage}
              </Text>
              {state.status === 'recoverableFailure' ? <Button label={t('common.retry')} variant="secondary" onPress={() => session.retry()} /> : null}
              {state.status === 'unrecoverableFailure' && state.error === 'camera_unavailable' ? (
                <Button
                  testID="record-camera-retry"
                  label={t('common.retry')}
                  variant="secondary"
                  onPress={() => {
                    session.retryCamera();
                    // A camera that errored may not restart by itself: mount a fresh one.
                    setCameraKey((k) => k + 1);
                  }}
                />
              ) : null}
            </View>
          ) : !recording && lowStorageMin < 5 ? (
            <View testID="record-low-storage" style={styles.scrim}>
              <Text testID="record-low-storage-text" variant="caption" color={palette.amber500} center>
                {lowStorageMin > 0 ? t('record.lowStorageSoon', { n: lowStorageMin }) : t('record.lowStorage')}
              </Text>
            </View>
          ) : null}
          {landscape ? footnote : null}
        </View>

        {/* Controls: bottom row in portrait, trailing column in landscape. */}
        <View
          style={
            landscape
              ? styles.controlsLandscape
              : [styles.controls, { paddingHorizontal: controlsLayout.paddingHorizontal, gap: controlsLayout.gap }]
          }
        >
          <View style={landscape ? styles.sideControlsLandscape : styles.sideControls}>
            {mode === 'timed' ? (
              <View testID="record-speed" style={controlsLayout.stackWpm ? styles.speedStacked : styles.speedRow}>
                {controlsLayout.stackWpm ? speedValue : null}
                <View style={styles.speedRow}>
                  <IconButton
                    icon="remove"
                    label={t('record.slower')}
                    accessibilityValue={speedA11yValue}
                    disabled={wpm <= MIN_WPM}
                    color="#fff"
                    background="rgba(0,0,0,0.35)"
                    onPress={() => changeWpm(-10)}
                  />
                  {controlsLayout.stackWpm ? null : speedValue}
                  <IconButton
                    icon="add"
                    label={t('record.faster')}
                    accessibilityValue={speedA11yValue}
                    disabled={wpm >= MAX_WPM}
                    color="#fff"
                    background="rgba(0,0,0,0.35)"
                    onPress={() => changeWpm(10)}
                  />
                </View>
              </View>
            ) : null}
          </View>

          <Pressable
            testID="record-button"
            accessibilityRole="button"
            accessibilityLabel={stoppingTake ? t('record.finalizing') : recording ? t('record.stop') : t('record.start')}
            accessibilityState={{ disabled: !canPress, busy: state.status === 'starting' || stoppingTake }}
            disabled={!canPress}
            onPress={onRecordPress}
            style={[styles.recordOuter, !canPress && styles.recordDisabled]}
          >
            <View style={[styles.recordInner, showStop && styles.recordInnerActive]} />
          </Pressable>

          <View style={landscape ? styles.sideControlsLandscape : styles.sideControls}>
            {mode === 'timed' ? (
              <IconButton
                icon={playing ? 'pause' : 'play'}
                label={playing ? t('record.pause') : t('record.play')}
                color="#fff"
                background="rgba(0,0,0,0.35)"
                onPress={() => setPlaying((p) => !p)}
              />
            ) : null}
            <IconButton icon="play-skip-back" label={t('record.restart')} color="#fff" background="rgba(0,0,0,0.35)" onPress={() => {
              prompterRef.current?.restart();
              markRestarted();
              if (voice) vf.resync(0);
            }} />
          </View>
        </View>
        {!landscape ? footnote : null}
      </SafeAreaView>

      {state.status === 'countdown' ? (
        <Pressable
          testID="record-countdown"
          style={styles.countdown}
          onPress={() => dispatch({ type: 'CANCEL_COUNTDOWN' })}
          accessibilityRole="button"
          accessibilityLabel={`${countdown}, ${t('record.countdownCancel')}`}
          // Android announces the changing label; iOS gets useAnnounce above.
          accessibilityLiveRegion="assertive"
          accessibilityViewIsModal
        >
          {/* Already 120 pt: Dynamic Type scaling would only push it off small screens. */}
          <Text variant="display" color="#fff" style={styles.countdownText} maxFontSizeMultiplier={1}>
            {countdown}
          </Text>
          <Text color="#fff">{t('record.countdownCancel')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1, gap: spacing.sm },
  overlayLandscape: { flexDirection: 'row' },
  main: { flex: 1, gap: spacing.sm },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md },
  center: { flex: 1, alignItems: 'center', gap: 2 },
  recPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: palette.rec500 },
  tabular: { fontVariant: ['tabular-nums'] },
  textSize: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  prompter: { flex: 1, marginHorizontal: spacing.sm, borderRadius: radius.lg, overflow: 'hidden' },
  // Texts on the live camera: dark enough that ink200 and amber500 keep 4.5:1 over a white scene.
  scrim: { alignSelf: 'center', maxWidth: '100%', backgroundColor: 'rgba(0,0,0,0.75)', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.md, marginHorizontal: spacing.md },
  notice: { marginHorizontal: spacing.lg, padding: spacing.md, gap: spacing.sm, borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.7)' },
  // Portrait: padding and gap come from recordControlsLayout (features/recording/controlsLayout).
  controls: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.sm },
  controlsLandscape: { width: LANDSCAPE_CONTROLS_WIDTH, alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.md },
  // Two equal flexible slots keep the record button centred; minWidth 0 lets them shrink to the row.
  sideControls: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  sideControlsLandscape: { width: LANDSCAPE_CONTROLS_WIDTH, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  speedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  speedStacked: { flexDirection: 'column', alignItems: 'center', gap: STACK_GAP },
  recordOuter: {
    width: RECORD_BUTTON_SIZE,
    height: RECORD_BUTTON_SIZE,
    flexShrink: 0,
    borderRadius: RECORD_BUTTON_SIZE / 2,
    borderWidth: 5,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Same dimming as a disabled Button or ListRow.
  recordDisabled: { opacity: 0.5 },
  recordInner: { width: 62, height: 62, borderRadius: 31, backgroundColor: palette.rec500 },
  recordInnerActive: { width: 30, height: 30, borderRadius: 6 },
  countdown: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)', gap: spacing.md },
  countdownText: { fontSize: 120, lineHeight: 130 },
  permission: { flex: 1, backgroundColor: palette.ink950, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
});
