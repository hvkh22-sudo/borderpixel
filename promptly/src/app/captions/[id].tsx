import { useEvent } from 'expo';
import { router, useLocalSearchParams } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, FlatList, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '../../components/Button';
import { DelayedLoading } from '../../components/DelayedLoading';
import { IconButton } from '../../components/IconButton';
import { ListRow } from '../../components/ListRow';
import { Segmented } from '../../components/Segmented';
import { Text } from '../../components/Text';
import { CaptionPreview } from '../../features/captions/CaptionPreview';
import { CaptionStylePicker } from '../../features/captions/CaptionStylePicker';
import {
  activeWordIndex,
  assessTranscript,
  capCueLines,
  cueHasWordTiming,
  correctWithScript,
  cueAt,
  deleteCue,
  estimateWordsFromTranscript,
  hasWordLevelTiming,
  MAX_CUE_CHARS,
  canMergeWithNext,
  mergeWithNext,
  normalizeCueTexts,
  segmentWords,
  segmentsToWords,
  shiftAll,
  splitCue,
  updateCueText,
  type Cue,
} from '../../features/captions/captions';
import { CAPTION_STYLES, type CaptionPosition, type CaptionStyleId } from '../../features/captions/captionStyles';
import { useAnnounce } from '../../hooks/useAnnounce';
import { formatClock, t } from '../../localization/i18n';
import { contentDirectionStyle, flipInRtl } from '../../localization/layoutDirection';
import { track } from '../../services/analytics';
import { support } from '../../services/deviceSupport';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { getRepositories } from '../../services/db';
import { recordingFile } from '../../services/files';
import { ensureSpeechPermission } from '../../services/speechEngine';
import { TranscriptionError, transcribeRecording } from '../../services/transcription';
import { useSettings } from '../../state/settings';
import type { Recording } from '../../storage/repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, readable, spacing, touchTarget } from '../../theme/tokens';

type Phase = 'idle' | 'working' | 'ready' | 'error';

export default function CaptionsEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const speechLocale = useSettings((s) => s.speechLocale);
  const [rec, setRec] = useState<Recording | null>(null);
  // The take is gone (deleted, or a stale link): say so instead of a Generate button that does nothing.
  const [missing, setMissing] = useState(false);
  const [scriptBody, setScriptBody] = useState('');
  const [cues, setCues] = useState<Cue[]>([]);
  const [phase, setPhase] = useState<Phase>('idle');
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [styleId, setStyleId] = useState<CaptionStyleId>('clean');
  const [position, setPosition] = useState<CaptionPosition>(() => useSettings.getState().captionPosition);
  const [useScript, setUseScript] = useState(true);
  const [frameWidth, setFrameWidth] = useState(200);
  const [part, setPart] = useState<{ n: number; total: number } | null>(null);
  const [justGenerated, setJustGenerated] = useState(false);
  /** Generated or edited captions not yet saved: leaving asks first (generation can take minutes). */
  const [dirty, setDirty] = useState(false);
  const wordHighlight = useSettings((s) => s.captionWordHighlight);
  // Style and word highlighting reach an exported file only through burn-in. Without it (the launch
  // build) they would only change this preview, so they are neither offered nor sold here.
  const burnInOk = support.burnIn().ok;
  const abortRef = useRef<AbortController | null>(null);

  const uri = rec ? recordingFile(rec.fileName).uri : null;
  const player = useVideoPlayer(uri, (p) => {
    p.timeUpdateEventInterval = 0.1;
  });
  const time = useEvent(player, 'timeUpdate', { currentTime: 0, currentLiveTimestamp: null, currentOffsetFromLive: null, bufferedPosition: 0 });

  useEffect(() => {
    void (async () => {
      const repos = await getRepositories();
      const r = await repos.recordings.get(id);
      setRec(r);
      if (!r) setMissing(true);
      // The script only improves spelling: failing to read it must not hide an existing take.
      if (r?.scriptId) setScriptBody((await repos.scripts.get(r.scriptId).catch(() => null))?.body ?? '');
      // Saved with no cues left: start over from "Generate" instead of an empty editor.
      if (r?.cues?.length) {
        // Cues saved before the two-line cap are split here, so the list matches the preview and no
        // field holds more than its maxLength (Android would cut the text to fit).
        setCues(capCueLines(r.cues));
        setStyleId(r.captionStyle ?? 'clean');
        setPosition(r.captionPosition);
        setPhase('ready');
      }
    })().catch((e: unknown) => {
      logDiagnostic('storage', 'captions_load_failed', e);
      setMissing(true); // the take itself could not be read
    });
    return () => abortRef.current?.abort();
  }, [id]);

  const generatingRef = useRef(false);
  const generate = async () => {
    // One run at a time: two runs would share the single recognizer and its listeners.
    if (!uri || !rec || generatingRef.current) return;
    generatingRef.current = true;
    // Created before the permission prompt, so Cancel works from the first moment.
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('working');
    setErrorKey(null);
    setPart(null);
    const started = Date.now();
    try {
      if (!(await ensureSpeechPermission())) throw new TranscriptionError('permission_denied');
      if (controller.signal.aborted) throw new TranscriptionError('cancelled');
      const durationMs = rec.durationMs || player.duration * 1000;
      const result = await transcribeRecording(uri, speechLocale, {
        signal: controller.signal,
        durationMs,
        onProgress: (n, total) => setPart({ n, total }),
      });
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
      setCues(segmentWords(words));
      setDirty(true);
      setPhase('ready');
      setJustGenerated(true);
      track({ name: 'captions_generated', words: words.length, durationSec: Math.round((Date.now() - started) / 1000) });
    } catch (e) {
      const code = e instanceof TranscriptionError ? e.code : 'failed';
      setErrorKey(`captions.errors.${code}`);
      setPhase('error');
      // A cancel (button or leaving the screen) is the user's choice, not a failure to count.
      if (code !== 'cancelled') {
        logDiagnostic('transcription', code, e);
        track({ name: 'captions_failed', code });
      }
    } finally {
      generatingRef.current = false;
    }
  };

  // F7: every caption style and word highlighting are free (only Voice Follow locks).
  const chooseStyle = (s: CaptionStyleId) => {
    setStyleId(s);
    setDirty(true);
  };

  const toggleHighlight = (v: boolean) => {
    useSettings.getState().set({ captionWordHighlight: v });
  };

  /** Saves the captions; on a failed write (e.g. a full disk) says so and keeps the edits. */
  const persist = async (): Promise<boolean> => {
    try {
      await (await getRepositories()).recordings.saveCaptions(id, capCueLines(normalizeCueTexts(cues)), styleId, position);
      return true;
    } catch (e) {
      logDiagnostic('storage', 'captions_save_failed', e);
      Alert.alert(t('captions.saveFailed'));
      return false;
    }
  };
  const save = async () => {
    if (!(await persist())) return;
    setDirty(false);
    router.back();
  };
  /** Back to the Generate step; hand edits not yet saved are only thrown away after asking. */
  const regenerate = () => {
    if (!dirty) return setPhase('idle');
    Alert.alert(t('captions.regenerateTitle'), t('captions.regenerateBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('captions.regenerate'), style: 'destructive', onPress: () => setPhase('idle') },
    ]);
  };
  const editCues = (f: (c: Cue[]) => Cue[]) => {
    setCues(f);
    setDirty(true);
  };
  // Generated captions can take minutes and live only in this screen until saved: if the app goes to
  // the background (where the OS may close it), save them so the work is not lost.
  const backgroundSave = useRef<() => void>(() => {});
  useEffect(() => {
    backgroundSave.current = () => {
      if (dirty && phase === 'ready') void persist().then((ok) => ok && setDirty(false));
    };
  });
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') backgroundSave.current();
    });
    return () => sub.remove();
  }, []);

  usePreventRemove(dirty, ({ repeat }) => {
    Alert.alert(t('captions.unsavedTitle'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('captions.discard'),
        style: 'destructive',
        onPress: () => {
          setDirty(false);
          repeat();
        },
      },
      {
        text: t('captions.save'),
        onPress: () =>
          void persist().then((ok) => {
            if (!ok) return;
            setDirty(false);
            repeat();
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
        ? t(errorKey as Parameters<typeof t>[0])
        : null,
  );
  useAnnounce(justGenerated ? t('a11y.captionsReady', { n: cues.length }) : null, 'all');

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
              <Button testID="captions-cancel" label={t('common.cancel')} variant="ghost" onPress={() => abortRef.current?.abort()} />
            </>
          ) : (
            <>
              {errorKey ? (
                <Text testID="captions-error" center accessibilityLiveRegion="assertive">
                  {t(errorKey as Parameters<typeof t>[0])}
                </Text>
              ) : null}
              {scriptBody ? <ListRow testID="captions-use-script" title={t('captions.useScript')} toggle={{ value: useScript, onChange: setUseScript }} /> : null}
              {errorKey === 'captions.errors.permission_denied' ? (
                // Denied for good: asking again does nothing, so offer the system setting.
                <Button testID="captions-open-settings" label={t('common.openSettings')} variant="secondary" onPress={() => void Linking.openSettings()} />
              ) : null}
              <Button testID="captions-generate" label={phase === 'error' ? t('common.retry') : t('captions.generate')} icon="text" onPress={generate} />
              <Text variant="caption" muted center>
                {t('captions.onDevice')}
              </Text>
            </>
          )}
        </View>
      ) : (
        <View style={styles.controls}>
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
            onChange={(p) => {
              setPosition(p);
              setDirty(true);
            }}
            options={[
              { value: 'upper', label: t('captions.upper') },
              { value: 'middle', label: t('captions.middle') },
              { value: 'lower', label: t('captions.lower') },
            ]}
          />
          <View style={styles.shiftRow}>
            <Text variant="callout">{t('captions.shiftAll')}</Text>
            <IconButton icon="play-back" iconStyle={flipInRtl()} label={t('a11y.shiftEarlier')} onPress={() => editCues((c) => shiftAll(c, -100))} />
            <IconButton icon="play-forward" iconStyle={flipInRtl()} label={t('a11y.shiftLater')} onPress={() => editCues((c) => shiftAll(c, 100))} />
          </View>
          <Button testID="captions-regenerate" label={t('captions.regenerate')} icon="refresh" variant="ghost" onPress={regenerate} />
        </View>
      )}
    </View>
  );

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

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      <FlatList
        data={phase === 'ready' ? cues : []}
        keyExtractor={(c) => c.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => (
          // Not one accessible element: on iOS that would hide the text field and the cue buttons
          // from VoiceOver. The timestamp is its own "play from" button instead.
          <View
            testID="caption-cue"
            style={[styles.cue, { backgroundColor: active?.id === item.id ? colors.primarySoft : colors.surface, borderColor: colors.border }]}
          >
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
              onChangeText={(v) => editCues((c) => updateCueText(c, item.id, v))}
              style={[styles.cueInput, { color: colors.text }, contentDirectionStyle(item.text)]}
              multiline
              accessibilityLabel={t('a11y.cueText', { n: index + 1, time: formatClock(item.startMs) })}
            />
            <View style={styles.cueActions}>
              <IconButton icon="cut-outline" size={18} label={t('captions.split')} onPress={() => editCues((c) => splitCue(c, item.id, Math.ceil(item.text.split(' ').length / 2)))} />
              <IconButton icon="git-merge-outline" size={18} label={t('captions.merge')} disabled={!canMergeWithNext(cues, item.id)} onPress={() => editCues((c) => mergeWithNext(c, item.id))} />
              <IconButton icon="trash-outline" size={18} label={t('captions.deleteCue')} onPress={() => editCues((c) => deleteCue(c, item.id))} />
            </View>
          </View>
        )}
      />
      {phase === 'ready' ? (
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <Button testID="captions-save" label={t('captions.save')} onPress={save} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  headerBlock: { gap: spacing.md, paddingBottom: spacing.md },
  video: { height: 320, aspectRatio: 9 / 16, alignSelf: 'center', backgroundColor: '#000', borderRadius: radius.lg, overflow: 'hidden' },
  generate: { gap: spacing.md, alignItems: 'stretch', paddingVertical: spacing.lg },
  controls: { gap: spacing.sm },
  shiftRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  list: { padding: spacing.lg, gap: spacing.sm, paddingBottom: 100, ...readable },
  cue: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth },
  time: { minWidth: 44, minHeight: touchTarget, justifyContent: 'center' },
  timeText: { fontVariant: ['tabular-nums'] },
  cueInput: { flex: 1, fontSize: 16, paddingVertical: 4 },
  cueActions: { flexDirection: 'row' },
  footer: { padding: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth },
});
