import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';

import { decorative } from '../../components/a11y';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { InlineTip } from '../../components/InlineTip';
import { ListRow } from '../../components/ListRow';
import { Screen } from '../../components/Screen';
import { Section } from '../../components/Section';
import { Segmented } from '../../components/Segmented';
import { Stepper } from '../../components/Stepper';
import { Text } from '../../components/Text';
import { checkFeature, LIMITS } from '../../features/monetization/entitlements';
import { shouldShowSetupTip } from '../../features/onboarding/firstRun';
import { MicCheckSheet, VERDICT_SHORT } from '../../features/recording/MicCheckSheet';
import type { MicInputKind, MicVerdict } from '../../features/recording/micCheck';
import {
  EMPTY_MIC_MEMORY,
  latestMicResult,
  MIC_MEMORY_KEY,
  micResultsByRecency,
  parseMicMemory,
  rememberMicResult,
  type MicMemory,
} from '../../features/recording/micCheckMemory';
import { activePreset, applyPreset, getPreset, RECORDING_PRESETS, type PresetId } from '../../features/recording/presets';
import { sampleLanguageOf } from '../../features/scripts/sample';
import { countPauses } from '../../features/teleprompter/marks';
import { suggestedTimedWpm } from '../../features/teleprompter/speakingRate';
import { MAX_WPM, MIN_WPM, WPM_STEP } from '../../features/teleprompter/scrollModel';
import { Teleprompter } from '../../features/teleprompter/Teleprompter';
import { countWords, speakingSecondsFromWords } from '../../features/voice-follow/text';
import { canonicalSpeechLocale, speechLocaleName } from '../../features/settings/speechLocales';
import { baseLanguage, formatDecimal, formatDuration, t, UI_LANGUAGES, type TKey } from '../../localization/i18n';
import { track } from '../../services/analytics';
import { getRepositories } from '../../services/db';
import { support } from '../../services/deviceSupport';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { whenMicReleased } from '../../services/micCheck';
import { ensureSpeechPermission, speechPermissionDeniedKey } from '../../services/speechEngine';
import { useAccess } from '../../state/access';
import { useFirstRun } from '../../state/firstRun';
import { useSettings, type ScrollMode } from '../../state/settings';
import { useLearnedWpm, useSpeakingRate } from '../../state/speakingRate';
import type { Script } from '../../storage/repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { radius, spacing, touchTarget } from '../../theme/tokens';
import { recognizerSettled, useRecheckUntil } from '../../hooks/useRecheckUntil';
import { useSingleFlight } from '../../hooks/useSingleFlight';

const MIC_KIND_LABEL: Record<MicInputKind, TKey> = {
  builtIn: 'micCheck.kindBuiltIn',
  bluetooth: 'micCheck.kindBluetooth',
  wired: 'micCheck.kindWired',
  usb: 'micCheck.kindUsb',
  other: 'micCheck.kindOther',
};

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const voiceFollowSettled = () => recognizerSettled(support.voiceFollow());

export default function Prepare() {
  useRecheckUntil(voiceFollowSettled);
  // `sampleLang`: set by Home's Try a sample when the sample's language differs from the speech language.
  const { id, sampleLang: sampleLangParam } = useLocalSearchParams<{ id: string; sampleLang?: string }>();
  const speechLocale = useSettings((s) => s.speechLocale);
  const [script, setScript] = useState<Script | null>(null);
  const prompter = useSettings((s) => s.prompter);
  const camera = useSettings((s) => s.camera);
  const captionPosition = useSettings((s) => s.captionPosition);
  const learnedWpm = useLearnedWpm();
  const paceWpm = useSpeakingRate((s) => suggestedTimedWpm(s.history));
  const { colors } = useTheme();
  const { setPrompter, setCamera } = useSettings.getState();
  const access = useAccess((s) => s.access);
  const usage = useAccess((s) => s.usage);
  const vfSupport = support.voiceFollow();
  const [micOpen, setMicOpen] = useState(false);
  // The last mic-check result for each kind of input, kept between visits (B114).
  const [micMemory, setMicMemory] = useState<MicMemory>(EMPTY_MIC_MEMORY);
  const micMemoryRef = useRef(micMemory);
  // Deleted script or stale link: no recording with an empty prompter.
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    void getRepositories()
      .then((r) => r.scripts.get(id))
      .then((s) => (s ? setScript(s) : setMissing(true)))
      .catch(() => setMissing(true));
  }, [id]);

  useEffect(() => {
    let alive = true;
    void getRepositories()
      .then((r) => r.kv.get<unknown>(MIC_MEMORY_KEY, null))
      .then((raw) => {
        // A check finished before the read came back is newer: keep it.
        if (!alive || micMemoryRef.current !== EMPTY_MIC_MEMORY) return;
        micMemoryRef.current = parseMicMemory(raw);
        setMicMemory(micMemoryRef.current);
      })
      .catch((e: unknown) => logDiagnostic('storage', 'mic_memory_load_failed', e));
    return () => {
      alive = false;
    };
  }, []);
  const onMicResult = (verdict: MicVerdict, input: MicInputKind) => {
    const next = rememberMicResult(micMemoryRef.current, input, verdict, Date.now());
    micMemoryRef.current = next;
    setMicMemory(next);
    void getRepositories()
      .then((r) => r.kv.set(MIC_MEMORY_KEY, next))
      .catch((e: unknown) => logDiagnostic('storage', 'mic_memory_save_failed', e));
  };
  const latestMic = latestMicResult(micMemory);
  const micResults = micResultsByRecency(micMemory)
    .map((r) => t('micCheck.lastCheckItem', { kind: t(MIC_KIND_LABEL[r.input]), verdict: t(VERDICT_SHORT[r.verdict]) }))
    .join(' · ');

  // First visit before any take: a one-time inline hint, and Timed (the most reliable mode) as the
  // starting point. The hint is marked seen as soon as it shows, so it never returns.
  // Decided once per visit (flags are hydrated before the first screen renders).
  const [setupTip, setSetupTip] = useState(() => {
    const fr = useFirstRun.getState();
    return fr.hydrated && shouldShowSetupTip(fr.flags);
  });
  const [setupTipShownOnMount] = useState(setupTip);
  useEffect(() => {
    if (!setupTipShownOnMount) return;
    useFirstRun.getState().dismiss('setupTipSeen');
    if (useSettings.getState().prompter.mode !== 'timed') useSettings.getState().setPrompter({ mode: 'timed' });
  }, [setupTipShownOnMount]);
  const dismissSetupTip = () => {
    setSetupTip(false);
    track({ name: 'first_run_step', step: 'setup_tip_dismissed' });
  };

  const accessLoaded = useAccess((s) => s.loaded);
  // Until purchases have loaded the answer is unknown: never downgrade or paywall a paying user then.
  const voiceGate = accessLoaded ? checkFeature('voiceFollow', access, usage) : { allowed: true as const };
  const voiceSupported = vfSupport.ok;

  // One paywall per tap: a double tap on Voice Follow would otherwise push it twice.
  const once = useSingleFlight();
  const openPaywall = once(() => {
    track({ name: 'voice_follow_gate_hit', screen: 'prepare' });
    router.push('/paywall?trigger=voiceFollow');
  }, 'open_paywall');
  const chooseMode = (mode: ScrollMode) => {
    if (mode === 'voice' && !voiceGate.allowed) {
      openPaywall();
      return;
    }
    setPrompter({ mode });
  };
  const preset = activePreset({ camera, prompter, captionPosition });
  const choosePreset = (presetId: PresetId) => {
    const s = useSettings.getState();
    useSettings.setState(applyPreset({ camera: s.camera, prompter: s.prompter, captionPosition: s.captionPosition }, presetId));
  };

  const mode: ScrollMode = prompter.mode === 'voice' && (!voiceSupported || !voiceGate.allowed) ? 'timed' : prompter.mode;

  // The camera must own the audio session: wait until a mic check has fully released it.
  // One record screen per tap: waiting for the mic leaves time for a second tap.
  const openingRef = useRef(false);
  const openCamera = async () => {
    if (openingRef.current) return;
    openingRef.current = true;
    try {
      await whenMicReleased();
      // Ask for speech recognition here, not over the live take (the record screen asks only if
      // this was skipped). Refused: Voice Follow cannot work, so say so before opening the camera.
      if (mode === 'voice' && !(await ensureSpeechPermission().catch(() => false))) {
        Alert.alert(t('prepare.modeVoice'), t(speechPermissionDeniedKey('voiceFollow')), [
          { text: t('common.openSettings'), onPress: () => void Linking.openSettings() },
          {
            text: t('prepare.useTimed'),
            onPress: () => {
              chooseMode('timed');
              router.push(`/record/${id}?mode=timed`);
            },
          },
          { text: t('common.cancel'), style: 'cancel' },
        ]);
        return;
      }
      router.push(`/record/${id}?mode=${mode}`);
    } finally {
      // Released after the push, so returning to this screen can start again.
      setTimeout(() => {
        openingRef.current = false;
      }, 800);
    }
  };

  // The unedited sample is recognized by its text: Retake returns with dismissTo, which drops
  // ?sampleLang. The param only covers the first render, before the script has loaded.
  const sampleLang = script ? (sampleLanguageOf(script.body) ?? undefined) : sampleLangParam;
  // Compared with the live speech language: the note goes once the user changes it in Settings.
  const sampleMismatch = !!sampleLang && UI_LANGUAGES.includes(sampleLang) && sampleLang !== baseLanguage(speechLocale);

  // Counted once per script, not on every render: each stepper tap re-renders this screen, and only
  // the speed changes the estimate.
  const scriptWords = useMemo(() => (script ? countWords(script.body) : 0), [script]);
  const scriptPauses = useMemo(() => (script ? countPauses(script.body) : 0), [script]);

  const modeHint =
    mode === 'manual' ? t('prepare.modeManualHint') : mode === 'timed' ? t('prepare.modeTimedHint') : t('prepare.modeVoiceHint');

  if (missing) {
    return (
      <Screen>
        <Text center accessibilityLiveRegion="polite">
          {t('errors.notFound')}
        </Text>
        <Button testID="prepare-not-found-back" label={t('common.back')} variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  // An empty script (Create › Blank, then Back) reached from the Home checklist: there is nothing to
  // read, so send the user to write it instead of recording under an empty prompter. A script with
  // no words (only emoji, symbols or `//` pauses) counts as empty: there is nothing to say, Timed
  // mode would have nothing to time and the estimate would read 0:00.
  if (script && scriptWords === 0) {
    return (
      <Screen>
        <Text center accessibilityLiveRegion="polite">
          {t('editor.emptyRecord')}
        </Text>
        <Button testID="prepare-empty-edit" label={t('prepare.writeScript')} onPress={() => router.replace(`/scripts/${id}`)} />
      </Screen>
    );
  }

  return (
    <Screen
      footer={<Button testID="prepare-start" label={t('prepare.start')} icon="videocam" variant="record" size="lg" onPress={() => void openCamera()} />}
    >
      <View style={styles.preview} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {script ? (
          <Teleprompter script={script.body} settings={{ ...prompter, mode }} mode="manual" playing={false} followCharOffset={null} />
        ) : null}
      </View>

      {setupTip ? (
        <InlineTip testID="setup-tip" icon="eye-outline" message={t('firstRun.setupTip')} onDismiss={dismissSetupTip}>
          <Text variant="caption" muted>
            {t('firstRun.setupTimed')}
          </Text>
          {/* Hidden for Pro, before purchases load and once the trial is used up (no 'trial' reason then).
              Names the takes that remain: Delete all my data resets this tip but keeps the usage count. */}
          {voiceSupported && voiceGate.allowed && voiceGate.reason === 'trial' ? (
            <Text variant="caption" muted>
              {t('firstRun.setupVoiceTrial', { n: voiceGate.remaining ?? LIMITS.freeVoiceFollowSessions })}
            </Text>
          ) : null}
        </InlineTip>
      ) : null}

      {sampleMismatch ? (
        <Card testID="prepare-sample-language">
          <Text variant="callout">
            {t('prepare.sampleLanguage', {
              language: t(`settings.speechLanguageNames.${sampleLang}` as TKey),
              speech: speechLocaleName(canonicalSpeechLocale(speechLocale)),
              settings: t('settings.title'),
              speechLanguage: t('settings.speechLanguage'),
            })}
          </Text>
          <Button
            testID="prepare-sample-speech-language"
            label={t('settings.speechLanguage')}
            icon="language"
            variant="secondary"
            onPress={once(() => router.push('/settings'), 'open_speech_settings')}
          />
        </Card>
      ) : null}

      <Section
        title={t('presets.title')}
        right={
          <Text variant="caption" muted>
            {preset ? t(getPreset(preset).nameKey) : t('presets.custom')}
          </Text>
        }
      >
        <View accessibilityRole="radiogroup" accessibilityLabel={t('presets.title')}>
          {RECORDING_PRESETS.map((p) => {
            const selected = p.id === preset;
            return (
              <Pressable
                key={p.id}
                testID={`preset-${p.id}`}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={t(p.nameKey)}
                accessibilityHint={t(p.detailKey)}
                onPress={() => choosePreset(p.id)}
                style={({ pressed }) => [styles.presetRow, pressed && { opacity: 0.7 }]}
              >
                <View style={styles.presetText}>
                  <Text variant="callout">{t(p.nameKey)}</Text>
                  <Text variant="caption" muted>
                    {t(p.detailKey)}
                  </Text>
                </View>
                <Ionicons {...decorative} name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selected ? colors.primary : colors.textMuted} />
              </Pressable>
            );
          })}
        </View>
      </Section>

      <Section title={t('prepare.mode')}>
        <View style={styles.pad}>
          <Segmented
            accessibilityLabel={t('prepare.mode')}
            value={mode}
            onChange={chooseMode}
            options={[
              { value: 'manual', label: t('prepare.modeManual'), testID: 'mode-manual' },
              { value: 'timed', label: t('prepare.modeTimed'), testID: 'mode-timed' },
              ...(voiceSupported ? [{ value: 'voice' as const, label: t('prepare.modeVoice'), badge: access.isPro ? undefined : t('common.pro'), testID: 'mode-voice' }] : []),
            ]}
          />
          <Text variant="caption" muted>
            {modeHint}
          </Text>
          {!vfSupport.ok ? (
            <Text variant="caption" muted>
              {`${t('prepare.voiceUnavailable')} ${t(`support.${vfSupport.reason}`)}`}
            </Text>
          ) : voiceGate.allowed && voiceGate.reason === 'trial' ? (
            <Text variant="caption" muted>
              {t('prepare.voiceTrial', { n: voiceGate.remaining ?? 0 })}
            </Text>
          ) : !voiceGate.allowed ? (
            // Says why Voice Follow is back to Timed once the free takes are used up.
            <Text testID="prepare-voice-trial-used" variant="caption" muted>
              {t('prepare.voiceTrialUsed', { n: LIMITS.freeVoiceFollowSessions })}
            </Text>
          ) : null}
        </View>
        {mode === 'timed' ? (
          <Stepper
            label={t('prepare.speed')}
            value={prompter.wpm}
            display={t('prepare.wpm', { n: prompter.wpm })}
            min={MIN_WPM}
            max={MAX_WPM}
            step={WPM_STEP}
            onChange={(wpm) => setPrompter({ wpm })}
            hint={script ? t('prepare.estimate', { duration: formatDuration(speakingSecondsFromWords(scriptWords, scriptPauses, prompter.wpm)) }) : undefined}
          />
        ) : null}
        {mode === 'timed' && learnedWpm != null && paceWpm != null ? (
          <View style={styles.paceRow}>
            <Text variant="caption" muted style={styles.flex}>
              {paceWpm === prompter.wpm ? t('prepare.paceInUse', { n: learnedWpm }) : t('prepare.yourPace', { n: learnedWpm })}
            </Text>
            {paceWpm !== prompter.wpm ? <Button label={t('prepare.usePace')} variant="ghost" onPress={() => setPrompter({ wpm: paceWpm })} /> : null}
          </View>
        ) : null}
      </Section>

      <Section title={t('prepare.display')}>
        <Stepper label={t('prepare.fontSize')} value={prompter.fontSize} display={`${prompter.fontSize}`} min={18} max={64} step={2} onChange={(fontSize) => setPrompter({ fontSize })} />
        <Stepper label={t('prepare.lineHeight')} value={prompter.lineHeight} display={formatDecimal(prompter.lineHeight, { min: 2, max: 2 })} min={1.1} max={2} step={0.05} onChange={(lineHeight) => setPrompter({ lineHeight })} />
        <Stepper label={t('prepare.textWidth')} value={prompter.textWidth} display={`${Math.round(prompter.textWidth * 100)}%`} min={0.5} max={0.96} step={0.04} onChange={(textWidth) => setPrompter({ textWidth })} />
        <Stepper
          label={t('prepare.readingLine')}
          hint={t('prepare.readingLineHint')}
          value={prompter.readingLine}
          display={`${Math.round(prompter.readingLine * 100)}%`}
          min={0.08}
          max={0.6}
          step={0.02}
          onChange={(readingLine) => setPrompter({ readingLine })}
        />
        <Stepper label={t('prepare.backdrop')} value={prompter.backdropOpacity} display={`${Math.round(prompter.backdropOpacity * 100)}%`} min={0} max={0.9} step={0.05} onChange={(backdropOpacity) => setPrompter({ backdropOpacity })} />
        <View style={styles.pad}>
          <Text variant="callout">{t('prepare.align')}</Text>
          <Segmented
            accessibilityLabel={t('prepare.align')}
            value={prompter.align}
            onChange={(align) => setPrompter({ align })}
            options={[
              { value: 'left', label: t('prepare.alignLeft') },
              { value: 'center', label: t('prepare.alignCenter') },
            ]}
          />
        </View>
        <ListRow title={t('prepare.readingGuide')} toggle={{ value: prompter.showReadingGuide, onChange: (showReadingGuide) => setPrompter({ showReadingGuide }) }} />
        <ListRow title={t('prepare.highContrast')} toggle={{ value: prompter.highContrast, onChange: (highContrast) => setPrompter({ highContrast }) }} />
        <ListRow title={t('prepare.mirror')} toggle={{ value: prompter.mirror, onChange: (mirror) => setPrompter({ mirror }) }} />
      </Section>

      <Section title={t('prepare.camera')}>
        <View style={styles.pad}>
          <Segmented
            accessibilityLabel={t('prepare.camera')}
            value={camera.position}
            onChange={(position) => setCamera({ position })}
            options={[
              { value: 'front', label: t('prepare.front'), testID: 'camera-front' },
              { value: 'back', label: t('prepare.back'), testID: 'camera-back' },
            ]}
          />
          <Text variant="callout">{t('prepare.orientation')}</Text>
          <Segmented
            accessibilityLabel={t('prepare.orientation')}
            value={camera.orientation}
            onChange={(orientation) => setCamera({ orientation })}
            options={[
              { value: 'portrait', label: t('prepare.portrait') },
              { value: 'landscape', label: t('prepare.landscape') },
            ]}
          />
          <Text variant="callout">{t('prepare.quality')}</Text>
          <Segmented
            accessibilityLabel={t('prepare.quality')}
            value={camera.resolution}
            onChange={(resolution) => setCamera({ resolution })}
            options={[
              { value: '1080p', label: '1080p' },
              { value: '720p', label: '720p' },
            ]}
          />
          <Text variant="callout">{t('prepare.frameRate')}</Text>
          <Segmented
            accessibilityLabel={t('prepare.frameRate')}
            value={camera.fps}
            onChange={(fps) => setCamera({ fps })}
            options={[30, 60].map((n) => ({ value: n as 30 | 60, label: t('prepare.fps', { n }) }))}
          />
          <Text variant="callout">{t('prepare.countdown')}</Text>
          <Segmented
            accessibilityLabel={t('prepare.countdown')}
            value={prompter.countdownSec}
            onChange={(countdownSec) => setPrompter({ countdownSec })}
            options={[0, 3, 5, 10].map((n) => ({ value: n as 0 | 3 | 5 | 10, label: n === 0 ? t('prepare.countdownOff') : t('common.seconds', { n }), testID: `countdown-${n}` }))}
          />
        </View>
        {camera.orientation === 'portrait' ? (
          <ListRow
            testID="prepare-safe-zone"
            title={t('prepare.safeZone')}
            subtitle={t('prepare.safeZoneHint')}
            toggle={{ value: camera.safeZoneGuide, onChange: (safeZoneGuide) => setCamera({ safeZoneGuide }) }}
          />
        ) : null}
        <ListRow
          title={t('micCheck.row')}
          subtitle={micResults ? t('micCheck.lastChecks', { list: micResults }) : t('micCheck.rowHint')}
          icon="mic-outline"
          value={latestMic ? t(VERDICT_SHORT[latestMic.verdict]) : undefined}
          onPress={() => setMicOpen(true)}
        />
      </Section>
      <MicCheckSheet visible={micOpen} onClose={() => setMicOpen(false)} onResult={onMicResult} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { height: 220, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#111' },
  pad: { gap: spacing.sm, paddingVertical: spacing.md },
  presetRow: { minHeight: touchTarget + 8, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  presetText: { flex: 1, gap: 2 },
  paceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.sm },
  flex: { flex: 1 },
});
