import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { decorative } from '../components/a11y';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { LoadError } from '../components/LoadError';
import { ModalStatusBar } from '../components/ModalStatusBar';
import { notify } from '../components/notify';
import { Screen } from '../components/Screen';
import { Segmented } from '../components/Segmented';
import { SupportAddressFallback } from '../components/SupportAddressFallback';
import { Text } from '../components/Text';
import {
  PLATFORMS,
  TONES,
  applyHook,
  diffWords,
  type Platform,
  type StudioRequest,
  type StudioResponse,
  type StudioTool,
  type Tone,
} from '../features/ai-script-studio/studio';
import { announce, useAnnounce } from '../hooks/useAnnounce';
import { useSingleFlight } from '../hooks/useSingleFlight';
import { formatDateTime, t, type TKey } from '../localization/i18n';
import { AiError, aiAvailable, runStudio } from '../services/ai';
import { track } from '../services/analytics';
import { config } from '../services/config';
import { getRepositories } from '../services/db';
import { logDiagnostic } from '../services/diagnosticsLog';
import { proJustGranted, useAccess } from '../state/access';
import { useFirstRun } from '../state/firstRun';
import { useSettings } from '../state/settings';
import { deriveTitle, type Script, type ScriptVersionRow } from '../storage/repositories';
import { useTheme } from '../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, spacing, touchTarget, typography } from '../theme/tokens';

const EDIT_TOOLS: StudioTool[] = ['improve', 'shorten', 'conversational', 'hook', 'tone', 'platform'];
const DURATIONS = [30, 60, 90, 180] as const;
/** Route params are untrusted (deep links): only known tools pass, so nothing else reaches analytics. */
const asTool = (v: string | undefined): StudioTool | null =>
  v === 'generate' || (EDIT_TOOLS as string[]).includes(v ?? '') ? (v as StudioTool) : null;

export default function Studio() {
  const params = useLocalSearchParams<{ scriptId?: string; tool?: string }>();
  const { colors } = useTheme();
  const [script, setScript] = useState<Script | null>(null);
  const [versions, setVersions] = useState<ScriptVersionRow[]>([]);
  const [tool, setTool] = useState<StudioTool | null>(asTool(params.tool) ?? (params.scriptId ? null : 'generate'));
  const [topic, setTopic] = useState('');
  const [keyPoints, setKeyPoints] = useState('');
  const [audience, setAudience] = useState('');
  const [platform, setPlatform] = useState<Platform>('tiktok');
  const [tone, setTone] = useState<Tone>('friendly');
  const [duration, setDuration] = useState<(typeof DURATIONS)[number]>(60);
  const [busy, setBusy] = useState(false);
  // Restoring a version writes history and leaves: once per tap.
  const once = useSingleFlight();
  // One paywall even when two runs (a double tap on Generate) both hit the quota.
  const oncePaywall = useSingleFlight();
  const [result, setResult] = useState<StudioResponse | null>(null);
  const [compare, setCompare] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aiConsent = useSettings((st) => st.aiConsent);
  const [reported, setReported] = useState(false);
  const [reportMailFailed, setReportMailFailed] = useState(false);
  // AI results: errors are live regions on Android; VoiceOver gets announcements for both outcomes.
  // "Draft ready" is announced from run() on success: the previous draft stays on screen through a
  // run, so a change of `result` is no signal (a failed Regenerate keeps it, a new one replaces it).
  useAnnounce(error);

  // A failed read says so with Retry: "No versions" would hide the pre-AI originals, and a draft
  // applied without the loaded script would become a new script instead of a new version.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    if (!params.scriptId) return;
    let alive = true;
    void (async () => {
      try {
        const r = await getRepositories();
        const s = await r.scripts.get(params.scriptId!);
        const v = await r.scripts.listVersions(params.scriptId!);
        if (!alive) return;
        setScript(s);
        setVersions(v);
      } catch (e) {
        logDiagnostic('storage', 'versions_load_failed', e);
        if (alive) setLoadFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [params.scriptId, loadAttempt]);

  // Leaving the Studio cancels a running request (Generate has no script id, so this is separate).
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async () => {
    if (!tool) return;
    const req: StudioRequest =
      tool === 'generate'
        ? { tool, topic, keyPoints: keyPoints || undefined, audience: audience || undefined, platform, tone, durationSec: duration }
        : {
            tool,
            script: script?.body ?? '',
            // Only what this tool shows a picker for: the hidden defaults would steer Improve or Shorten.
            platform: tool === 'platform' || tool === 'hook' ? platform : undefined,
            tone: tool === 'tone' ? tone : undefined,
            durationSec: tool === 'shorten' ? duration : undefined,
          };
    setBusy(true);
    setError(null);
    // The current draft lives only here: it stays until a new one arrives, so a failed Regenerate
    // (timeout, offline, quota and the paywall) does not lose it. Its apply buttons are off meanwhile.
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await runStudio(req, controller.signal);
      setResult(res);
      announce(t('a11y.draftReady'), 'all');
      setReported(false);
      setReportMailFailed(false);
      track({ name: 'ai_request', tool, ok: true });
    } catch (e) {
      const code = e instanceof AiError ? e.code : 'server_error';
      // The screen was left: no error on a screen that is gone, no paywall over another one.
      if (code === 'aborted' || controller.signal.aborted) return;
      // Only a free user is sent to the paywall. A Lifetime owner's AI credits are one-time and there is
      // nothing more to sell; a subscriber's allowance renews monthly, and the paywall would only offer
      // Lifetime, which swaps that allowance for the one-time grant.
      // Right after a purchase or restore the AI server can still see Free (it caches that for 30 s
      // after a 402): say the plan is activating instead of "used up", and sell nothing.
      const source = useAccess.getState().access.source;
      const quotaKey: TKey | null =
        code !== 'quota_exceeded'
          ? null
          : proJustGranted()
            ? 'studio.errors.activating'
            : source === 'lifetime'
              ? 'studio.errors.quota_exceeded_lifetime'
              : source === 'subscription'
                ? 'studio.errors.quota_exceeded_monthly'
                : null;
      setError(t(quotaKey ?? (`studio.errors.${code}` as TKey)));
      track({ name: 'ai_request', tool, ok: false });
      if (code === 'quota_exceeded' && quotaKey === null) oncePaywall(() => router.push('/paywall?trigger=general'), 'open_paywall')();
    } finally {
      setBusy(false);
    }
  };

  const applyingRef = useRef(false);
  const [applying, setApplying] = useState(false);
  // One apply per result: a second tap would add duplicate versions or scripts and navigate back twice.
  const apply = async (text: string) => {
    if (applyingRef.current) return;
    applyingRef.current = true;
    setApplying(true);
    try {
      await applyDraft(text);
    } catch {
      applyingRef.current = false;
      setApplying(false);
      notify(t('errors.generic'));
    }
  };

  const applyDraft = async (text: string) => {
    const repos = await getRepositories();
    if (!script) {
      const s = await repos.scripts.create({ title: deriveTitle(text, topic || t('common.untitled')), body: text });
      track({ name: 'script_created', source: 'ai' });
      useFirstRun.getState().complete('firstScriptCreated');
      router.replace(`/scripts/${s.id}`);
      return;
    }
    // Keep the pre-AI text recoverable, then apply.
    await repos.scripts.addVersion(script.id, script.body, 'before_ai');
    await repos.scripts.update(script.id, { body: text });
    await repos.scripts.addVersion(script.id, text, tool ?? 'improve');
    notify(t('studio.applied'));
    router.back();
  };

  const restoreVersion = async (v: ScriptVersionRow) => {
    if (!script) return;
    // Same text: nothing to restore. Writing would add a history row and move "Last edited".
    if (v.body === script.body) {
      router.back();
      return;
    }
    const repos = await getRepositories();
    await repos.scripts.addVersion(script.id, script.body, 'before_restore');
    await repos.scripts.update(script.id, { body: v.body });
    router.back();
  };

  if (loadFailed) {
    return (
      <Screen>
        <ModalStatusBar />
        {aiAvailable() ? null : <Stack.Screen options={{ title: t('studio.history') }} />}
        <LoadError
          testID="studio-load-retry"
          onRetry={() => {
            setLoadFailed(false);
            setLoadAttempt((n) => n + 1);
          }}
        />
      </Screen>
    );
  }

  if (!aiAvailable()) {
    // Without the AI service this screen is version history only (opened by the editor's Versions
    // button); nothing here may say a feature is unavailable (App Review 2.1).
    return (
      <Screen>
        <ModalStatusBar />
        <Stack.Screen options={{ title: t('studio.history') }} />
        {versions.length > 0 ? (
          <VersionList versions={versions} onRestore={once(restoreVersion, 'restore_version')} />
        ) : (
          <Text muted center>
            {t('studio.noVersions')}
          </Text>
        )}
      </Screen>
    );
  }

  if (!aiConsent) {
    return (
      <Screen>
        <ModalStatusBar />
        <Card>
          <Ionicons {...decorative} name="shield-checkmark-outline" size={28} color={colors.primary} />
          <Text variant="headline" accessibilityRole="header">{t('studio.consentTitle')}</Text>
          <Text>{t('studio.disclosure')}</Text>
          <Button label={t('studio.consentAllow')} onPress={() => useSettings.getState().set({ aiConsent: true })} />
          <Button label={t('studio.consentNotNow')} variant="ghost" onPress={() => router.back()} />
        </Card>
        {versions.length > 0 ? <VersionList versions={versions} onRestore={once(restoreVersion, 'restore_version')} /> : null}
      </Screen>
    );
  }

  const report = () => {
    if (!tool) return;
    track({ name: 'ai_output_reported', tool });
    setReportMailFailed(false);
    // Content is never sent automatically; the user chooses what to include in the email.
    // "Reported" only once the mail app has opened; with no mail app, show the address to copy instead.
    Linking.openURL(`mailto:${config.supportEmail}?subject=${encodeURIComponent(`AI draft report (${tool})`)}`).then(
      () => setReported(true),
      () => setReportMailFailed(true),
    );
  };

  const inputStyle = [styles.input, typography.body, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.inputBorder }];

  return (
    <Screen keyboard>
      <ModalStatusBar />
      <Text variant="caption" muted>
        {t('studio.disclosure')}
      </Text>

      {!tool ? (
        <View style={styles.tools}>
          {EDIT_TOOLS.map((k) => (
            <Card key={k} onPress={() => setTool(k)} accessibilityLabel={t(`studio.tools.${k}` as TKey)}>
              <Text variant="headline">{t(`studio.tools.${k}` as TKey)}</Text>
              <Text variant="caption" muted>
                {t(`studio.toolHints.${k}` as TKey)}
              </Text>
            </Card>
          ))}
          {versions.length > 0 ? <VersionList versions={versions} onRestore={once(restoreVersion, 'restore_version')} /> : null}
        </View>
      ) : (
        <View style={styles.form}>
          <Text variant="title" accessibilityRole="header">
            {t(`studio.tools.${tool}` as TKey)}
          </Text>
          {tool === 'generate' ? (
            <>
              <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE} value={topic} onChangeText={setTopic} placeholder={t('studio.topic')} placeholderTextColor={colors.textMuted} style={inputStyle} accessibilityLabel={t('studio.topic')} maxLength={300} />
              <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE} value={keyPoints} onChangeText={setKeyPoints} placeholder={t('studio.keyPoints')} placeholderTextColor={colors.textMuted} style={[inputStyle, styles.multi]} multiline accessibilityLabel={t('studio.keyPoints')} maxLength={1500} />
              <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE} value={audience} onChangeText={setAudience} placeholder={t('studio.audience')} placeholderTextColor={colors.textMuted} style={inputStyle} accessibilityLabel={t('studio.audience')} maxLength={200} />
            </>
          ) : null}
          {tool === 'generate' || tool === 'platform' || tool === 'hook' ? (
            <>
              <Text variant="overline" muted accessibilityRole="header" accessibilityLabel={t('studio.platformLabel')}>
                {t('studio.platformLabel').toUpperCase()}
              </Text>
              <Segmented accessibilityLabel={t('studio.platformLabel')} value={platform} onChange={setPlatform} options={PLATFORMS.map((p) => ({ value: p, label: t(`platform.${p}` as TKey) }))} />
            </>
          ) : null}
          {tool === 'generate' || tool === 'tone' ? (
            <>
              <Text variant="overline" muted accessibilityRole="header" accessibilityLabel={t('studio.toneLabel')}>
                {t('studio.toneLabel').toUpperCase()}
              </Text>
              <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={t('studio.toneLabel')}>
                {TONES.map((x) => (
                  <Pressable
                    key={x}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: tone === x }}
                    accessibilityLabel={t(`tone.${x}` as TKey)}
                    onPress={() => setTone(x)}
                    style={[styles.chip, { borderColor: tone === x ? colors.primary : colors.border, backgroundColor: tone === x ? colors.primarySoft : colors.surface }]}
                  >
                    <Text variant="callout">{t(`tone.${x}` as TKey)}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}
          {tool === 'generate' || tool === 'shorten' ? (
            <>
              <Text variant="overline" muted accessibilityRole="header" accessibilityLabel={t('studio.duration')}>
                {t('studio.duration').toUpperCase()}
              </Text>
              <Segmented accessibilityLabel={t('studio.duration')} value={duration} onChange={setDuration} options={DURATIONS.map((d) => ({ value: d, label: t('common.seconds', { n: d }) }))} />
            </>
          ) : null}
          <Button label={busy ? t('studio.running') : t('studio.run')} icon="sparkles" onPress={run} loading={busy} disabled={tool === 'generate' ? !topic.trim() : !script?.body.trim()} />
          {/* An empty script (Create > Blank) can't be edited: say why Run is off instead of a field error. */}
          {tool !== 'generate' && script && !script.body.trim() ? (
            <Text variant="caption" muted center>
              {t('studio.errors.script_required')}
            </Text>
          ) : null}
          {busy ? <ActivityIndicator color={colors.primary} {...decorative} /> : null}
          {error ? (
            <Text center color={colors.danger} accessibilityLiveRegion="assertive">
              {error}
            </Text>
          ) : null}
        </View>
      )}

      {result ? (
        <View style={styles.form}>
          <View style={styles.resultHeader}>
            <Text variant="headline" accessibilityRole="header">
              {t('studio.result')}
            </Text>
            {script && tool !== 'hook' ? <Button label={t('studio.compare')} variant="ghost" selected={compare} onPress={() => setCompare((c) => !c)} /> : null}
          </View>
          {tool === 'hook' ? (
            // The strongest opening is in `text`; with no alternatives it still gets its Insert button.
            (result.alternatives?.length ? result.alternatives : [result.text]).map((h) => (
              <Card key={h}>
                <Text>{h}</Text>
                <Button label={t('studio.insertHook')} variant="secondary" onPress={() => apply(applyHook(script?.body ?? '', h))} disabled={applying || busy} />
              </Card>
            ))
          ) : (
            <Card>
              {compare && script ? (
                <Text>
                  {diffWords(script.body, result.text).map((p, i) => (
                    <Text key={i} style={p.kind === 'added' ? { color: colors.success, textDecorationLine: 'underline' } : p.kind === 'removed' ? { color: colors.danger, textDecorationLine: 'line-through' } : undefined}>
                      {p.text}
                    </Text>
                  ))}
                </Text>
              ) : (
                <Text selectable>{result.text}</Text>
              )}
            </Card>
          )}
          <Text variant="caption" muted>
            {t('studio.draftNote')} · {t('studio.remaining', { n: result.remaining })}
          </Text>
          {tool !== 'hook' ? <Button label={t('studio.useDraft')} onPress={() => apply(result.text)} loading={applying} disabled={applying || busy} /> : null}
          <Button label={t('studio.regenerate')} variant="ghost" icon="refresh" onPress={run} disabled={busy} />
          {reported ? (
            <Text variant="caption" muted center accessibilityLiveRegion="polite">
              {t('studio.reported')}
            </Text>
          ) : config.supportEmail ? (
            <Button label={t('studio.report')} variant="ghost" icon="flag-outline" onPress={report} />
          ) : null}
          {reportMailFailed && !reported ? <SupportAddressFallback address={config.supportEmail} testIDPrefix="studio" /> : null}
        </View>
      ) : null}
    </Screen>
  );
}

/** Readable name of where a version came from (the stored value is an internal code). */
function versionSourceLabel(source: string): string {
  if (source === 'before_ai') return t('studio.versionSource.beforeAi');
  if (source === 'before_restore') return t('studio.versionSource.beforeRestore');
  if (source === 'manual') return '';
  return t('studio.versionSource.aiDraft');
}

function VersionList({ versions, onRestore }: { versions: ScriptVersionRow[]; onRestore: (v: ScriptVersionRow) => void }) {
  return (
    <View style={styles.form}>
      <Text variant="headline" accessibilityRole="header">
        {t('studio.history')}
      </Text>
      {/* Every stored version (the repository keeps 30): the pre-AI original must stay restorable. */}
      {versions.map((v) => (
        <Card key={v.id}>
          <Text variant="caption" muted>
            {[formatDateTime(v.createdAt), versionSourceLabel(v.source)].filter(Boolean).join(' · ')}
          </Text>
          <Text numberOfLines={3}>{v.body}</Text>
          <Button label={t('studio.restore')} variant="ghost" onPress={() => onRestore(v)} />
        </Card>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tools: { gap: spacing.md },
  form: { gap: spacing.md },
  input: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, minHeight: 48 },
  multi: { minHeight: 96, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { paddingHorizontal: spacing.md, minHeight: touchTarget, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1 },
  resultHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
