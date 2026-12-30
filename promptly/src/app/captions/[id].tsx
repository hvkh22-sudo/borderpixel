import { useEvent } from 'expo';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { HeaderHeightContext, usePreventRemove } from 'expo-router/react-navigation';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../components/Button';
import { DelayedLoading } from '../../components/DelayedLoading';
import { IconButton } from '../../components/IconButton';
import { keyboardAvoidBehavior } from '../../components/keyboardBehavior';
import { ListRow } from '../../components/ListRow';
import { notify } from '../../components/notify';
import { Segmented } from '../../components/Segmented';
import { Text } from '../../components/Text';
import { CaptionPreview } from '../../features/captions/CaptionPreview';
import { CaptionStylePicker } from '../../features/captions/CaptionStylePicker';
import {
  activeWordIndex,
  applyCaptionEdit,
  assessTranscript,
  canNudgeCue,
  capCueLines,
  clampShift,
  countMatches,
  formatCueTime,
  NUDGE_STEP_MS,
  nudgeCue,
  replaceInCues,
  sameCues,
  splitCueAtCursor,
  undoCaptionEdit,
  type CaptionHistory,
  type CueEdge,
  type DroppedWordTiming,
  cueHasWordTiming,
  correctWithScript,
  collapsedCursor,
  collapseTypedWhitespace,
  cueAt,
  deleteCue,
  droppedWordTiming,
  estimateWordsFromTranscript,
  hasCaptionText,
  hasWordLevelTiming,
  MAX_CUE_CHARS,
  canMergeWithNext,
  mergeWithNext,
  normalizeCueTexts,
  restoreWordTiming,
  segmentWords,
  segmentsToWords,
  shiftAll,
  updateCueText,
  VERTICAL_SEGMENTATION,
  type Cue,
} from '../../features/captions/captions';
import { CAPTION_STYLES, type CaptionPosition, type CaptionStyleId } from '../../features/captions/captionStyles';
import { canRestoreAudio } from '../../features/recording/finalizeTake';
import { announce, useAnnounce } from '../../hooks/useAnnounce';
import { useSingleFlight } from '../../hooks/useSingleFlight';
import { formatClock, formatDecimal, t } from '../../localization/i18n';
import { contentDirectionStyle, flipInRtl } from '../../localization/layoutDirection';
import { track } from '../../services/analytics';
import { support } from '../../services/deviceSupport';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { getRepositories } from '../../services/db';
import { preparePlaybackAudio } from '../../services/playbackAudio';
import { recordingFile } from '../../services/files';
import { ensureSpeechPermission, speechPermissionDeniedKey } from '../../services/speechEngine';
import { TranscriptionError, transcribeRecording } from '../../services/transcription';
import { leaveGuardsOff } from '../../state/session';
import { useSettings } from '../../state/settings';
import type { Recording } from '../../storage/repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, readable, spacing, touchTarget } from '../../theme/tokens';
import { useReadableGutter } from '../../theme/useReadableGutter';
import { recognizerSettled, useRecheckUntil } from '../../hooks/useRecheckUntil';

type Phase = 'idle' | 'working' | 'ready' | 'error';

const EMPTY_HISTORY: CaptionHistory = { present: { cues: [], shiftMs: 0 }, past: [] };

/** What was last loaded or saved; leaving asks first only when the screen differs from it. */
interface SavedCaptions {
  cues: Cue[];
  styleId: CaptionStyleId;
  position: CaptionPosition;
}

/** Seconds for the shift readout, e.g. "0.3" / "0,3" (Latin digits, like every other number here). */
function formatSeconds(ms: number): string {
  return formatDecimal(Math.abs(ms) / 1000, { min: 1, max: 2 });
}

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const captionsSettled = () => recognizerSettled(support.captions());

const permissionDeniedKey = () => speechPermissionDeniedKey('captions');

/** No sound to caption: transcribing again cannot help, so no Retry is offered for these. */
const NO_AUDIO_KEYS: readonly string[] = ['captions.errors.no_audio', 'captions.errors.no_audio_restorable'];

/**
 * The device cannot caption (Android: no on-device recognizer, or promptly-media missing): Retry fails
 * the same way every time, so none is offered.
 */
const UNSUPPORTED_KEY = 'captions.errors.unsupported_device';

/**
 * No on-device recognizer for the chosen speech language: Retry with the same language fails the same
 * way, so the screen opens Settings (Speech language) instead, and offers Generate again once it changes.
 */
const LANGUAGE_KEY = 'captions.errors.language_not_supported';

/**
 * iOS: speech recognition is not allowed (Siri/Dictation off or restricted, assets missing). Retry fails
 * the same way until that is fixed in Settings, so none is offered; coming back to the app clears it.
 */
const SERVICE_KEY = 'captions.errors.service_not_allowed';

/** An error key's text; the language error names where the speech language is chosen. */
const errorText = (key: string) =>
  t(key as Parameters<typeof t>[0], { settings: t('settings.title'), speechLanguage: t('settings.speechLanguage') });

/** A cue's start or end readout, e.g. "Start 0:01.2" (shown and, after a nudge, announced). */
const edgeLabel = (cue: Cue, edge: CueEdge) =>
  t(edge === 'start' ? 'captions.cueStart' : 'captions.cueEnd', { time: formatCueTime(edge === 'start' ? cue.startMs : cue.endMs) });

/** A shift-all or nudge tap: announced once the readout it changed has re-rendered. */
interface TimingTap {
  cueId?: string;
  edge?: CueEdge;
}

export default function CaptionsEditor() {
  useRecheckUntil(captionsSettled);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const gutter = useReadableGutter();
  // The header grows with the text size, so offset the keyboard by its measured height (as Screen does).
  const headerHeight = useContext(HeaderHeightContext) ?? 90;
  const speechLocale = useSettings((s) => s.speechLocale);
  const [rec, setRec] = useState<Recording | null>(null);
  // The take is gone (deleted, or a stale link): say so instead of a Generate button that does nothing.
  const [missing, setMissing] = useState(false);
  const [scriptBody, setScriptBody] = useState('');
  // B115: the cues, the shift-all total and the undo steps. Every cue edit goes through editCues or
  // shiftBy, so Undo covers text, split, merge, delete, nudge, shift and replace alike.
  const [history, setHistory] = useState<CaptionHistory>(EMPTY_HISTORY);
  const cues = history.present.cues;
  /** Word timing each cue's text edits dropped (by cue id), restored when its text is typed back. */
  const droppedWordsRef = useRef<Record<string, DroppedWordTiming>>({});
  /** New captions (loaded or generated): nothing to undo, no shift yet, no dropped word timing. */
  const startFrom = (c: Cue[]) => {
    droppedWordsRef.current = {};
    setHistory({ present: { cues: c, shiftMs: 0 }, past: [] });
  };
  /**
   * Remembered word timing belongs to a cue's span as it was: a nudge, split, merge or delete changes
   * that span (or reuses the id), so typing the old text back must not bring stale times back.
   */
  const forgetWordTiming = (...ids: (string | undefined)[]) => {
    for (const k of ids) if (k !== undefined) delete droppedWordsRef.current[k];
  };
  /** The cue whose start/end buttons are open. */
  const [timingFor, setTimingFor] = useState<string | null>(null);
  /** Last cursor position reported by each cue's field (split at the cursor). */
  const cursorRef = useRef<Record<string, number>>({});
  /**
   * A field's text as typed, while its value is the collapsed one (a typed Return or second space):
   * the field reports the cursor in this raw text, before or after the change depending on the
   * platform, so the next reported cursor is mapped through it (see onCueTextChange).
   */
  const rawTextRef = useRef<Record<string, string>>({});
  /** Drops cursor positions an edit made stale (all of them without ids). */
  const forgetCursors = (...ids: (string | undefined)[]) => {
    if (ids.length === 0) {
      cursorRef.current = {};
      rawTextRef.current = {};
    }
    for (const k of ids) {
      if (k === undefined) continue;
      delete cursorRef.current[k];
      delete rawTextRef.current[k];
    }
  };
  const onCueTextChange = (id: string, v: string) => {
    if (collapseTypedWhitespace(v) !== v) {
      // A cursor reported before the change is in the raw text: map it now. One reported after it is
      // mapped when it arrives (onCueSelection).
      cursorRef.current[id] = collapsedCursor(v, cursorRef.current[id] ?? v.length);
      rawTextRef.current[id] = v;
    } else {
      delete rawTextRef.current[id];
    }
    editCues((c, shiftMs) => {
      const edited = updateCueText(c, id, v);
      const dropped = droppedWordTiming(c, edited, id, shiftMs);
      if (dropped) droppedWordsRef.current[id] = dropped;
      // Typed back to the text its word timing was measured for: the timing (and highlight) returns,
      // so the captions are not dirty and are saved as they were.
      return restoreWordTiming(edited, id, droppedWordsRef.current[id], shiftMs);
    }, `text:${id}`);
  };
  const onCueSelection = (id: string, start: number) => {
    const raw = rawTextRef.current[id];
    delete rawTextRef.current[id];
    // Mapping a cursor that is already in the collapsed text changes nothing up to the collapsed run,
    // which is where the field puts it after a Return or second space.
    cursorRef.current[id] = raw === undefined ? start : collapsedCursor(raw, start);
  };
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  /**
   * The last Replace all's count and the cues it produced: shown only while those cues are on screen,
   * so Undo, a later edit or a new Generate brings back the live match count.
   */
  const [replaced, setReplaced] = useState<{ n: number; cues: Cue[] } | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [errorKey, setErrorKey] = useState<string | null>(null);
  /**
   * Why the last Generate again was cancelled or failed (an error key): a note above the kept
   * captions, removed once the user edits or saves them, or starts another run.
   */
  const [runError, setRunError] = useState<string | null>(null);
  // Back from Settings with another speech language: the language error no longer applies, so the
  // Generate step returns (adjusted while rendering, as React suggests for state that follows a prop).
  const [seenLocale, setSeenLocale] = useState(speechLocale);
  if (seenLocale !== speechLocale) {
    setSeenLocale(speechLocale);
    if (runError === LANGUAGE_KEY) setRunError(null);
    if (errorKey === LANGUAGE_KEY) {
      setErrorKey(null);
      setPhase('idle');
    }
  }
  const [notes, setNotes] = useState<string[]>([]);
  const [styleId, setStyleId] = useState<CaptionStyleId>('clean');
  const [position, setPosition] = useState<CaptionPosition>(() => useSettings.getState().captionPosition);
  const [useScript, setUseScript] = useState(true);
  const [frameWidth, setFrameWidth] = useState(200);
  const [part, setPart] = useState<{ n: number; total: number } | null>(null);
  /** The captions as last loaded or saved; null for generated captions not saved yet. */
  const [saved, setSaved] = useState<SavedCaptions | null>(() => ({ cues: [], styleId: 'clean', position: useSettings.getState().captionPosition }));
  const wordHighlight = useSettings((s) => s.captionWordHighlight);
  // Style and word highlighting reach an exported file only through burn-in. Without it (the launch
  // build) they would only change this preview, so they are neither offered nor sold here.
  const burnInOk = support.burnIn().ok;
  const abortRef = useRef<AbortController | null>(null);
  /**
   * The take has captions stored on disk (loaded, or saved here, by hand or by the background save).
   * Generate again asks before replacing them even with no edits on screen: once the new captions
   * are ready, the background save writes them over the stored ones.
   */
  const onDiskRef = useRef(false);

  const uri = rec ? recordingFile(rec.fileName).uri : null;
  const player = useVideoPlayer(uri, (p) => {
    p.timeUpdateEventInterval = 0.1;
  });
  const time = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });
  /**
   * Stops the take before another screen covers this one (Settings, or any other way away), so it
   * does not keep playing, with sound, out of sight. On unmount the player may already be released,
   * and a released player throws: there is nothing left to stop then.
   */
  const pausePlayer = useCallback(() => {
    try {
      player.pause();
    } catch {
      // Released with the screen: already silent.
    }
  }, [player]);
  useFocusEffect(useCallback(() => pausePlayer, [pausePlayer]));
  // Recording leaves the iOS audio session playing through the earpiece.
  useFocusEffect(preparePlaybackAudio);

  useEffect(() => {
    void (async () => {
      const repos = await getRepositories();
      const r = await repos.recordings.get(id);
      setRec(r);
      if (!r) setMissing(true);
      // The script only improves spelling: failing to read it must not hide an existing take.
      if (r?.scriptId) setScriptBody((await repos.scripts.get(r.scriptId).catch(() => null))?.body ?? '');
      // Saved with no cues left, or only blank ones (an older build kept cues whose text was
      // cleared): start over from "Generate" instead of an editor of empty fields. Nothing is
      // deleted here; the stored row stays until a save or a generation replaces it.
      if (r?.cues && hasCaptionText(r.cues)) {
        // Cues saved before the two-line cap are split here, so the list matches the preview and no
        // field holds more than its maxLength (Android would cut the text to fit).
        const loaded = capCueLines(r.cues);
        startFrom(loaded);
        setStyleId(r.captionStyle ?? 'clean');
        setPosition(r.captionPosition);
        setSaved({ cues: loaded, styleId: r.captionStyle ?? 'clean', position: r.captionPosition });
        onDiskRef.current = true;
        setPhase('ready');
      } else if (r?.audioMissing) {
        // Saved without sound: say so at once instead of a Generate that can only fail. A take that
        // kept its audio can get it back with Restore sound on the take screen.
        setErrorKey(canRestoreAudio(r.fileName) ? 'captions.errors.no_audio_restorable' : 'captions.errors.no_audio');
        setPhase('error');
      }
    })().catch((e: unknown) => {
      logDiagnostic('storage', 'captions_load_failed', e);
      setMissing(true); // the take itself could not be read
    });
    return () => abortRef.current?.abort();
  }, [id]);

  /**
   * Generation can run for minutes (a long take is transcribed part by part on Android), and an
   * auto-lock (30 s in Low Power Mode) would suspend the app and fail the run. The screen stays
   * awake only while it runs: finishing, failing or cancelling leaves 'working', and closing the
   * screen runs the cleanup even if the run has not settled yet. A tag of its own, so the
   * recorder's keep-awake is never released from here.
   */
  const keepAwakeTag = `captions-${useId()}`;
  const working = phase === 'working';
  useEffect(() => {
    if (!working) return;
    // Not being able to keep the screen on must not stop the captions.
    activateKeepAwakeAsync(keepAwakeTag).catch((e: unknown) => logDiagnostic('transcription', 'keep_awake_failed', e));
    return () => {
      deactivateKeepAwake(keepAwakeTag).catch(() => {});
    };
  }, [working, keepAwakeTag]);

  const generatingRef = useRef(false);
  /**
   * The captions on screen when Generate again left them (cues, shift and undo steps, with their
   * notes): a run that is cancelled or fails brings them back, unsaved edits still unsaved, instead
   * of the first-run error screen. Null on a first Generate, or when there was no caption text.
   */
  const keptRef = useRef<{ history: CaptionHistory; notes: string[] } | null>(null);
  /** Captions finished while the app was in the background: saved once they are on screen. */
  const saveWhenReadyRef = useRef(false);
  /**
   * Shows a cancelled or failed run: a Generate again over captions brings them back as they were
   * (saved or not) with a note above them, not a screen that hides them.
   */
  const showFailure = (key: string) => {
    const kept = keptRef.current;
    keptRef.current = null;
    if (kept) {
      setHistory(kept.history);
      setNotes(kept.notes);
      setRunError(key);
      setPhase('ready');
      announce(errorText(key), 'all');
    } else {
      setErrorKey(key);
      setPhase('error');
    }
  };
  /**
   * Cancel leaves 'working' at once: a native transcription may never settle. The run is aborted,
   * and whatever it does later is ignored.
   */
  const cancel = () => {
    if (!generatingRef.current) return;
    generatingRef.current = false;
    abortRef.current?.abort();
    showFailure('captions.errors.cancelled');
  };
  const generate = async () => {
    // One run at a time: two runs would share the single recognizer and its listeners.
    if (!uri || !rec || generatingRef.current) return;
    generatingRef.current = true;
    // Created before the permission prompt, so Cancel works from the first moment.
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('working');
    setErrorKey(null);
    setRunError(null);
    setPart(null);
    const started = Date.now();
    try {
      if (!(await ensureSpeechPermission())) throw new TranscriptionError('permission_denied');
      if (controller.signal.aborted) return;
      const durationMs = rec.durationMs || player.duration * 1000;
      const result = await transcribeRecording(uri, speechLocale, {
        signal: controller.signal,
        durationMs,
        onProgress: (n, total) => {
          if (!controller.signal.aborted) setPart({ n, total });
        },
      });
      // Finished after Cancel (or after the screen closed): the user chose not to have this result.
      if (controller.signal.aborted) return;
      let words = segmentsToWords(result.segments);
      if (words.length === 0 && result.transcript) {
        words = estimateWordsFromTranscript(result.transcript, 0, durationMs);
      }
      if (useScript && scriptBody) words = correctWithScript(words, scriptBody);
      const quality = assessTranscript(words);
      if (!quality.hasSpeech) throw new TranscriptionError('no_speech');
      const n: string[] = [];
      if (!hasWordLevelTiming(words)) n.push(t(burnInOk ? 'captions.estimatedTiming' : 'captions.estimatedTimingNoHighlight'));
      if (quality.lowConfidenceRatio > 0.2) n.push(t('captions.lowConfidence'));
      // Missing parts are reported, never filled in.
      for (const g of result.gaps ?? []) {
        n.push(
          g.reason === 'stopped_early'
            ? t('captions.partialEnd', { at: formatClock(g.startMs) })
            : t('captions.gap', { from: formatClock(g.startMs), to: formatClock(g.endMs) }),
        );
      }
      setNotes(n);
      // The take's length keeps the last cue's padding inside the video.
      const generated = segmentWords(words, VERTICAL_SEGMENTATION, durationMs);
      keptRef.current = null;
      startFrom(generated);
      forgetCursors();
      setSaved(null);
      setPhase('ready');
      // Finished while away (background, or 'inactive' in the iOS app switcher, where a swipe kills the
      // app with no further event): nothing is coming to save it, so it is saved on the next render
      // (backgroundSave). Generate again already asked before replacing stored captions.
      if (AppState.currentState !== 'active') saveWhenReadyRef.current = true;
      // Once per Generate (later edits change the count but are not announced).
      announce(t('a11y.captionsReady', { n: generated.length }), 'all');
      track({ name: 'captions_generated', words: words.length, durationSec: Math.round((Date.now() - started) / 1000) });
    } catch (e) {
      // Cancelled (Cancel already updated the screen) or the screen closed: not a failure to show or count.
      if (controller.signal.aborted) return;
      const code = e instanceof TranscriptionError ? e.code : 'failed';
      showFailure(code === 'permission_denied' ? permissionDeniedKey() : `captions.errors.${code}`);
      if (code !== 'cancelled') {
        logDiagnostic('transcription', code, e);
        track({ name: 'captions_failed', code });
      }
    } finally {
      // A run started after this one was cancelled holds the lock now.
      if (abortRef.current === controller) generatingRef.current = false;
    }
  };

  // F7: every caption style and word highlighting are free (only Voice Follow locks).
  const chooseStyle = (s: CaptionStyleId) => setStyleId(s);

  const toggleHighlight = (v: boolean) => {
    useSettings.getState().set({ captionWordHighlight: v });
  };

  /** Generated or edited captions not yet saved: leaving asks first (generation can take minutes). */
  const current: SavedCaptions = { cues, styleId, position };
  const dirty = saved === null || saved.styleId !== styleId || saved.position !== position || !sameCues(saved.cues, cues);
  /** Saves the captions; on a failed write (e.g. a full disk) says so and keeps the edits. */
  const persist = async (): Promise<boolean> => {
    const snapshot = current;
    // Cues whose text was cleared are dropped: all of them cleared is stored as [] (no captions).
    const toStore = capCueLines(normalizeCueTexts(snapshot.cues));
    try {
      await (await getRepositories()).recordings.saveCaptions(id, toStore, snapshot.styleId, snapshot.position);
      // The screen as saved (blank cues included), so it is not dirty until the next edit.
      setSaved(snapshot);
      // What is on disk, not on screen: a fully cleared set stored nothing for Generate again to replace.
      onDiskRef.current = toStore.length > 0;
      return true;
    } catch (e) {
      logDiagnostic('storage', 'captions_save_failed', e);
      notify(t('captions.saveFailed'));
      return false;
    }
  };
  /** One save per tap: a double tap would otherwise go back twice and also close the Take screen. */
  const once = useSingleFlight();
  const save = async () => {
    if (!(await persist())) return;
    setRunError(null);
    router.back();
  };
  /** Leaves the captions for the Generate step, keeping them for a run that is cancelled or fails. */
  const toGenerateStep = () => {
    keptRef.current = hasCaptionText(history.present.cues) ? { history, notes } : null;
    setPhase('idle');
  };
  /** Back to the Generate step; edits not yet saved, or captions stored on disk, are only replaced after asking. */
  const regenerate = () => {
    if (!dirty && !onDiskRef.current) return toGenerateStep();
    Alert.alert(t('captions.regenerateTitle'), t(onDiskRef.current ? 'captions.regenerateSavedBody' : 'captions.regenerateBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('captions.regenerate'), style: 'destructive', onPress: toGenerateStep },
    ]);
  };
  /** `key`: a run of edits with the same key (typing in one caption, repeated taps) is one undo step. */
  const editCues = (f: (c: Cue[], shiftMs: number) => Cue[], key?: string) => {
    setRunError(null);
    setHistory((h) => applyCaptionEdit(h, { cues: f(h.present.cues, h.present.shiftMs), shiftMs: h.present.shiftMs }, key));
  };
  /** VoiceOver ignores the readouts' live regions: the last timing tap is announced (effect below). */
  const [timingTap, setTimingTap] = useState<TimingTap | null>(null);
  const announcedTapRef = useRef<TimingTap | null>(null);
  /** The take's length when known: no caption is nudged or shifted past its end. */
  const takeMs = rec?.durationMs ? rec.durationMs : player.duration > 0 ? Math.round(player.duration * 1000) : undefined;
  const shiftBy = (deltaMs: number) => {
    setRunError(null);
    setHistory((h) => {
      const applied = clampShift(h.present.cues, deltaMs, takeMs);
      return applyCaptionEdit(h, { cues: shiftAll(h.present.cues, applied), shiftMs: h.present.shiftMs + applied }, 'shift');
    });
    setTimingTap({});
  };
  const undo = () => {
    // Restored texts no longer match the cursor positions their fields reported.
    forgetCursors();
    setRunError(null);
    setHistory(undoCaptionEdit);
  };
  const nudge = (cueId: string, edge: CueEdge, deltaMs: number) => {
    forgetWordTiming(cueId);
    editCues((c) => nudgeCue(c, cueId, edge, deltaMs, takeMs), `nudge:${cueId}:${edge}`);
    setTimingTap({ cueId, edge });
  };
  const matchCount = useMemo(() => countMatches(cues, findText), [cues, findText]);
  const replaceAll = () => {
    forgetCursors();
    const out = replaceInCues(cues, findText, replaceText);
    setReplaced({ n: out.count, cues: out.cues });
    editCues(() => out.cues);
  };
  const replacedCount = replaced && replaced.cues === cues ? replaced.n : null;
  const findStatus = replacedCount !== null ? t('captions.replaced', { n: replacedCount }) : t('captions.matches', { n: matchCount });
  useAnnounce(replacedCount !== null ? findStatus : null);
  const shiftMs = history.present.shiftMs;
  const shiftLabel =
    shiftMs === 0 ? t('captions.shiftNone') : t(shiftMs > 0 ? 'captions.shiftLater' : 'captions.shiftEarlier', { s: formatSeconds(shiftMs) });
  // After each tap only (never on first render): the new total, or the nudged edge's readout.
  useEffect(() => {
    if (!timingTap || timingTap === announcedTapRef.current) return;
    announcedTapRef.current = timingTap;
    if (!timingTap.cueId || !timingTap.edge) return announce(shiftLabel);
    const cue = cues.find((c) => c.id === timingTap.cueId);
    if (cue) announce(edgeLabel(cue, timingTap.edge));
  });
  // Generated captions can take minutes and live only in this screen until saved: if the app leaves the
  // foreground (background, where the OS may close it, or 'inactive' in the iOS app switcher, where a
  // swipe kills it with no 'background' event), save them so the work is not lost.
  const backgroundSave = useRef<() => void>(() => {});
  /** A background save is writing: a later event in the meantime ('inactive' then 'background') does not write again. */
  const backgroundSavingRef = useRef(false);
  useEffect(() => {
    backgroundSave.current = () => {
      if (!dirty || phase !== 'ready' || backgroundSavingRef.current) return;
      backgroundSavingRef.current = true;
      void persist().finally(() => {
        backgroundSavingRef.current = false;
      });
    };
    // Runs only while mounted, so captions that finish after the screen closed are not saved.
    if (saveWhenReadyRef.current && phase === 'ready') {
      saveWhenReadyRef.current = false;
      backgroundSave.current();
    }
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') backgroundSave.current();
    });
    return () => sub.remove();
  }, []);

  // Back in the app (e.g. from Settings, where Dictation is turned on): offer Generate again.
  useEffect(() => {
    if (errorKey !== SERVICE_KEY) return;
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      setErrorKey(null);
      setPhase('idle');
    });
    return () => sub.remove();
  }, [errorKey]);

  usePreventRemove(dirty, ({ repeat }) => {
    const discard = () => {
      setSaved(current);
      repeat();
    };
    // Delete all is returning to Home: the take is gone, there is nothing left to save into.
    if (leaveGuardsOff()) {
      discard();
      return;
    }
    Alert.alert(t('captions.unsavedTitle'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('captions.discard'), style: 'destructive', onPress: discard },
      {
        text: t('captions.save'),
        onPress: () =>
          void persist().then((ok) => {
            if (ok) repeat();
          }),
      },
    ]);
  });

  const nowMs = time.currentTime * 1000;
  const active = cueAt(cues, nowMs);
  // The overlay shows what the video and the SRT will get: cues longer than two lines are split there.
  const shownCues = useMemo(() => capCueLines(cues), [cues]);
  const shown = cueAt(shownCues, nowMs);
  const highlightOn = burnInOk && wordHighlight;
  const anyWordTiming = cues.some(cueHasWordTiming);
  const highlightHint = !CAPTION_STYLES[styleId].highlightColor
    ? t('captions.wordHighlightHint')
    : anyWordTiming && !cues.every(cueHasWordTiming)
      ? t('captions.wordHighlightEdited')
      : undefined;

  // Android reads the live-region texts below; VoiceOver needs explicit announcements.
  useAnnounce(
    phase === 'working'
      ? part && part.total > 1
        ? `${t('captions.generating')} ${t('captions.part', { n: part.n, total: part.total })}`
        : t('captions.generating')
      : phase === 'error' && errorKey
        ? errorText(errorKey)
        : null,
  );

  // A gone take comes first: "not supported here" would hide that a stale link points nowhere.
  if (missing) {
    return (
      <View style={[styles.flex, styles.controls, { backgroundColor: colors.background, justifyContent: 'center' }]}>
        <Text center accessibilityLiveRegion="polite">
          {t('preview.notFound')}
        </Text>
        <Button testID="captions-not-found-back" label={t('common.back')} variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  const capSupport = support.captions();
  if (!capSupport.ok) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text testID="captions-unsupported" center>{t('captions.errors.unsupported_device')}</Text>
        <Text center muted>
          {t(`support.${capSupport.reason}`)}
        </Text>
      </View>
    );
  }

  /** The one-tap way out of an error, on the error screen and on the note above kept captions. */
  const errorAction = (key: string | null) => {
    // Denied for good: asking again does nothing, so offer the system setting.
    if (key === permissionDeniedKey()) {
      return <Button testID="captions-open-settings" label={t('common.openSettings')} variant="secondary" onPress={() => void Linking.openSettings()} />;
    }
    // Settings opens at the top, where Speech language is; coming back with another one offers Generate.
    if (key === LANGUAGE_KEY) {
      return <Button testID="captions-speech-language" label={t('settings.speechLanguage')} icon="language" variant="secondary" onPress={once(() => (pausePlayer(), router.push('/settings')), 'open_speech_settings')} />;
    }
    return null;
  };

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.video} onLayout={(e) => setFrameWidth(e.nativeEvent.layout.width)}>
        {uri ? <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls /> : null}
        <CaptionPreview
          text={shown?.text ?? null}
          // Without burn-in the style picker is hidden, so a style saved earlier (e.g. a Pro one) is not
          // shown here either; it stays stored for a build that can burn it in.
          styleId={burnInOk ? styleId : 'clean'}
          position={position}
          frameWidth={frameWidth}
          activeWord={highlightOn && shown ? activeWordIndex(shown, nowMs) : -1}
        />
      </View>
      {phase !== 'ready' ? (
        <View style={styles.generate}>
          {!rec ? (
            // Still reading the take: a Generate button now would do nothing.
            <DelayedLoading testID="captions-loading" />
          ) : phase === 'working' ? (
            <>
              <ActivityIndicator color={colors.primary} />
              <Text testID="captions-working" muted accessibilityLiveRegion="polite">
                {t('captions.generating')}
              </Text>
              {part && part.total > 1 ? (
                <Text variant="caption" muted accessibilityLiveRegion="polite">
                  {t('captions.part', { n: part.n, total: part.total })}
                </Text>
              ) : null}
              <Button testID="captions-cancel" label={t('common.cancel')} variant="ghost" onPress={cancel} />
            </>
          ) : (
            <>
              {errorKey ? (
                <Text testID="captions-error" center accessibilityLiveRegion="assertive">
                  {errorText(errorKey)}
                </Text>
              ) : null}
              {scriptBody ? <ListRow testID="captions-use-script" title={t('captions.useScript')} toggle={{ value: useScript, onChange: setUseScript }} /> : null}
              {errorAction(errorKey)}
              {errorKey && (NO_AUDIO_KEYS.includes(errorKey) || errorKey === LANGUAGE_KEY || errorKey === SERVICE_KEY || errorKey === UNSUPPORTED_KEY) ? null : (
                <Button testID="captions-generate" label={phase === 'error' ? t('common.retry') : t('captions.generate')} icon="text" onPress={generate} />
              )}
              <Text variant="caption" muted center>
                {t('captions.onDevice')}
              </Text>
            </>
          )}
        </View>
      ) : (
        <View style={styles.controls}>
          {runError ? (
            <>
              <Text testID="captions-run-note" variant="caption" color={colors.warning}>
                {errorText(runError)}
              </Text>
              {errorAction(runError)}
            </>
          ) : null}
          {notes.map((n) => (
            <Text key={n} variant="caption" color={colors.warning}>
              {n}
            </Text>
          ))}
          {burnInOk ? (
            <>
              <Text variant="overline" muted accessibilityRole="header" accessibilityLabel={t('captions.style.label')}>
                {t('captions.style.label').toUpperCase()}
              </Text>
              <CaptionStylePicker value={styleId} onChange={chooseStyle} showProBadge={false} />
              {anyWordTiming ? (
                <ListRow
                  title={t('captions.wordHighlight')}
                  subtitle={highlightHint}
                  toggle={{ value: highlightOn, onChange: toggleHighlight }}
                />
              ) : null}
            </>
          ) : null}
          <Segmented
            accessibilityLabel={t('captions.position')}
            value={position}
            onChange={setPosition}
            options={[
              { value: 'upper', label: t('captions.upper') },
              { value: 'middle', label: t('captions.middle') },
              { value: 'lower', label: t('captions.lower') },
            ]}
          />
          <View style={styles.shiftRow}>
            <Text variant="callout">{t('captions.shiftAll')}</Text>
            <IconButton icon="play-back" iconStyle={flipInRtl()} label={t('a11y.shiftEarlier')} onPress={() => shiftBy(-NUDGE_STEP_MS)} />
            <IconButton
              icon="play-forward"
              iconStyle={flipInRtl()}
              label={t('a11y.shiftLater')}
              disabled={clampShift(cues, NUDGE_STEP_MS, takeMs) === 0}
              onPress={() => shiftBy(NUDGE_STEP_MS)}
            />
            <Text testID="captions-shift-total" variant="caption" muted accessibilityLiveRegion="polite" style={styles.timeText}>
              {shiftLabel}
            </Text>
          </View>
          <Button testID="captions-find-toggle" label={t('captions.findReplace')} icon="search" variant="ghost" selected={findOpen} onPress={() => setFindOpen((o) => !o)} />
          {findOpen ? (
            <View style={styles.findPanel}>
              <TextInput
                testID="captions-find"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                value={findText}
                onChangeText={(v) => {
                  setFindText(v);
                  setReplaced(null);
                }}
                placeholder={t('captions.find')}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('captions.find')}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.findInput, { color: colors.text, borderColor: colors.inputBorder }, contentDirectionStyle(findText)]}
              />
              <TextInput
                testID="captions-replace"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                value={replaceText}
                onChangeText={(v) => {
                  setReplaceText(v);
                  setReplaced(null);
                }}
                placeholder={t('captions.replaceWith')}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel={t('captions.replaceWith')}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.findInput, { color: colors.text, borderColor: colors.inputBorder }, contentDirectionStyle(replaceText)]}
              />
              <View style={styles.shiftRow}>
                <Text variant="caption" muted accessibilityLiveRegion="polite" style={styles.flex}>
                  {findText ? findStatus : ''}
                </Text>
                <Button testID="captions-replace-all" label={t('captions.replaceAll')} variant="secondary" disabled={matchCount === 0} onPress={replaceAll} />
              </View>
            </View>
          ) : null}
          <Button testID="captions-regenerate" label={t('captions.regenerate')} icon="refresh" variant="ghost" onPress={regenerate} />
        </View>
      )}
    </View>
  );

  return (
    // Like Screen: the bottom inset keeps the footer off the home indicator / Android navigation bar
    // (edge-to-edge), and the list plus the pinned footer avoid the keyboard together, so the footer
    // rides on top of it and the cue being edited (even the last one) can scroll above it. 'padding' on
    // iOS and edge-to-edge Android 11+, where the window is not resized (see keyboardAvoidBehavior).
    <SafeAreaView edges={['bottom', 'left', 'right']} style={[styles.flex, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        testID="captions-keyboard"
        style={styles.flex}
        behavior={keyboardAvoidBehavior()}
        keyboardVerticalOffset={headerHeight}
      >
        <FlatList
          testID="captions-list"
          data={phase === 'ready' ? cues : []}
          keyExtractor={(c) => c.id}
          ListHeaderComponent={header}
          contentContainerStyle={[styles.list, { paddingHorizontal: spacing.lg + gutter }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          extraData={`${timingFor ?? ''}|${active?.id ?? ''}`}
          renderItem={({ item, index }) => (
            // Not one accessible element: on iOS that would hide the text field and the cue buttons
            // from VoiceOver. The timestamp is its own "play from" button instead.
            <View
              testID="caption-cue"
              style={[styles.cue, { backgroundColor: active?.id === item.id ? colors.primarySoft : colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.cueRow}>
                <Pressable
                  testID="caption-cue-seek"
                  accessibilityRole="button"
                  accessibilityLabel={t('a11y.cueSeek', { time: formatClock(item.startMs) })}
                  accessibilityState={{ selected: active?.id === item.id }}
                  onPress={() => {
                    player.currentTime = item.startMs / 1000;
                  }}
                  style={styles.time}
                >
                  <Text variant="caption" muted style={styles.timeText}>
                    {formatClock(item.startMs)}
                  </Text>
                </Pressable>
                <TextInput
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  value={item.text}
                  // Never shorter than the text already there: maxLength counts UTF-16 units, so a cue with
                  // emoji can fit two lines and still be longer, and Android cuts text past maxLength.
                  maxLength={Math.max(MAX_CUE_CHARS, item.text.length)}
                  onChangeText={(v) => onCueTextChange(item.id, v)}
                  onSelectionChange={(e) => onCueSelection(item.id, e.nativeEvent.selection.start)}
                  style={[styles.cueInput, { color: colors.text }, contentDirectionStyle(item.text)]}
                  multiline
                  accessibilityLabel={t('a11y.cueText', { n: index + 1, time: formatClock(item.startMs) })}
                />
              </View>
              <View style={styles.cueActions}>
                <IconButton
                  icon="timer-outline"
                  size={18}
                  label={t('captions.adjustTiming')}
                  color={timingFor === item.id ? colors.primary : undefined}
                  expanded={timingFor === item.id}
                  onPress={() => setTimingFor((open) => (open === item.id ? null : item.id))}
                />
                <IconButton
                  icon="cut-outline"
                  size={18}
                  label={t('captions.split')}
                  accessibilityHint={t('captions.splitHint')}
                  onPress={() => {
                    const cursor = cursorRef.current[item.id];
                    forgetCursors(item.id);
                    forgetWordTiming(item.id);
                    editCues((c) => splitCueAtCursor(c, item.id, cursor));
                  }}
                />
                <IconButton
                  icon="git-merge-outline"
                  size={18}
                  label={t('captions.merge')}
                  disabled={!canMergeWithNext(cues, item.id)}
                  onPress={() => {
                    forgetCursors(item.id, cues[index + 1]?.id);
                    forgetWordTiming(item.id, cues[index + 1]?.id);
                    editCues((c) => mergeWithNext(c, item.id));
                  }}
                />
                <IconButton
                  icon="trash-outline"
                  size={18}
                  label={t('captions.deleteCue')}
                  onPress={() => {
                    forgetCursors(item.id);
                    forgetWordTiming(item.id);
                    editCues((c) => deleteCue(c, item.id));
                  }}
                />
              </View>
              {timingFor === item.id ? (
                <View style={styles.timingRow}>
                  {(['start', 'end'] as const).map((edge) => (
                    <View key={edge} style={styles.nudgeGroup}>
                      <Text variant="caption" accessibilityLiveRegion="polite" style={styles.timeText}>
                        {edgeLabel(item, edge)}
                      </Text>
                      <IconButton
                        icon="play-back"
                        size={18}
                        iconStyle={flipInRtl()}
                        label={t(edge === 'start' ? 'a11y.startEarlier' : 'a11y.endEarlier')}
                        disabled={!canNudgeCue(cues, index, edge, -NUDGE_STEP_MS, takeMs)}
                        onPress={() => nudge(item.id, edge, -NUDGE_STEP_MS)}
                      />
                      <IconButton
                        icon="play-forward"
                        size={18}
                        iconStyle={flipInRtl()}
                        label={t(edge === 'start' ? 'a11y.startLater' : 'a11y.endLater')}
                        disabled={!canNudgeCue(cues, index, edge, NUDGE_STEP_MS, takeMs)}
                        onPress={() => nudge(item.id, edge, NUDGE_STEP_MS)}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          )}
        />
        {phase === 'ready' ? (
          <View style={[styles.footer, styles.footerRow, { borderTopColor: colors.border }]}>
            <IconButton testID="captions-undo" icon="arrow-undo" iconStyle={flipInRtl()} label={t('captions.undo')} disabled={history.past.length === 0} onPress={undo} />
            <Button testID="captions-save" label={t('captions.save')} onPress={() => once(save, 'save_captions')()} style={styles.flex} />
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  headerBlock: { gap: spacing.md, paddingBottom: spacing.md },
  video: { height: 320, aspectRatio: 9 / 16, alignSelf: 'center', backgroundColor: '#000', borderRadius: radius.lg, overflow: 'hidden' },
  generate: { gap: spacing.md, alignItems: 'stretch', paddingVertical: spacing.lg },
  controls: { gap: spacing.sm },
  shiftRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  findPanel: { gap: spacing.sm },
  // B84: outlined fields draw a 1 pt inputBorder outline (≥ 3:1), not a hairline divider.
  findInput: { minHeight: touchTarget, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16 },
  list: { padding: spacing.lg, gap: spacing.sm, paddingBottom: 100 },
  cue: { gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  cueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  time: { minWidth: 44, minHeight: touchTarget, justifyContent: 'center' },
  timeText: { fontVariant: ['tabular-nums'] },
  cueInput: { flex: 1, fontSize: 16, paddingVertical: 4 },
  // Under the text, at the end edge (flex-end follows the layout direction).
  cueActions: { flexDirection: 'row', justifyContent: 'flex-end' },
  timingRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: spacing.lg },
  nudgeGroup: { flexDirection: 'row', alignItems: 'center' },
  footer: { padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
