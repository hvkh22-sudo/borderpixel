import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useMemo, useRef, type ComponentRef } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { decorative } from '../components/a11y';
import { useSingleFlight } from '../hooks/useSingleFlight';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { IconButton } from '../components/IconButton';
import { Text } from '../components/Text';
import { checklistView, type ChecklistStep } from '../features/onboarding/firstRun';
import { isUnreadableRecovered } from '../features/recording/unreadableTake';
import { FirstRunChecklist } from '../features/onboarding/FirstRunChecklist';
import { hasUserContent } from '../features/scripts/content';
import { sampleLanguageFor, sampleScriptFor } from '../features/scripts/sample';
import { estimateSpeakingSeconds } from '../features/voice-follow/text';
import { useFocusData } from '../hooks/useAsyncData';
import { baseLanguage, currentLanguage, formatClock, formatDateTime, formatDuration, t } from '../localization/i18n';
import { contentTextStyle, flipInRtl } from '../localization/layoutDirection';
import { track } from '../services/analytics';
import { APP_NAME } from '../services/config';
import { getRepositories } from '../services/db';
import { useFirstRun } from '../state/firstRun';
import { useSession } from '../state/session';
import { useSettings } from '../state/settings';
import { useDurationWpm } from '../state/speakingRate';
import { useTheme } from '../theme/ThemeProvider';
import { radius, readable, spacing } from '../theme/tokens';
import { useReadableGutter } from '../theme/useReadableGutter';
import Onboarding from './onboarding';

export default function Home() {
  const { colors } = useTheme();
  const gutter = useReadableGutter();
  const onboardingDone = useSettings((s) => s.onboardingDone);
  const recoveredTakeIds = useSession((s) => s.recoveredTakeIds);
  const paceWpm = useDurationWpm();
  // B100: reloads when the editor's write or discard on leaving lands after this screen's focus load.
  // Also when launch-time orphan recovery reports takes (it finishes after the first focus load), so
  // Recent takes and the checklist match the banner; dismissing it (or Delete all) reloads once more.
  // The card counts the recovered takes still in storage at the last load, not the launch-time count.
  const scriptsVersion = useSession((s) => s.scriptsVersion);
  const firstRunHydrated = useFirstRun((s) => s.hydrated);
  const firstRunFlags = useFirstRun((s) => s.flags);
  const takeMarked = firstRunFlags.firstTakeRecorded;
  // Takes saved or deleted on another screen (Take screen, Takes). Home stays mounted under them
  // but a covered screen does not reload on a deps change (only once focused again, and the first
  // frames back would show the old takes): this loads right away, so Home is current when uncovered.
  const takesVersion = useSession((s) => s.takesVersion);
  const { data, error: loadError, reload, refresh } = useFocusData(async () => {
    const repos = await getRepositories();
    // Only the three shown: not every script body and every take's captions on each focus.
    // The recovered takes still there: one deleted from any screen (take screen, Takes) no longer
    // counts once Home is back in focus. Only looked up while the card has takes to report.
    const [scripts, takes, recoveredLeft] = await Promise.all([
      repos.scripts.list({ sort: 'recent', limit: 3 }),
      repos.recordings.listSummaries({ limit: 3 }),
      Promise.all(recoveredTakeIds.map((id) => repos.recordings.get(id))).then((rows) => rows.flatMap((r) => (r ? [r.id] : []))),
    ]);
    return { scripts, takes, recoveredLeft, takeMarked };
  }, [scriptsVersion, recoveredTakeIds, takeMarked]);
  const loadedTakesVersion = useRef(takesVersion);
  useEffect(() => {
    if (loadedTakesVersion.current === takesVersion) return;
    loadedTakesVersion.current = takesVersion;
    refresh();
  }, [takesVersion, refresh]);
  // Ids dismissed since this load (tap, Delete all) hide the card at once; ids published since then
  // show once the reload their change starts has checked them.
  const recoveredTakes = recoveredTakeIds.filter((id) => data?.recoveredLeft.includes(id)).length;
  // The only take deleted (Take screen, Takes): the milestone stays set, but the checklist goes back
  // to Record instead of celebrating a take that is gone. Before the first load, and while the load
  // shown predates the milestone (the first take, marked while Home was covered, until the focus
  // reload lands), trust the milestone: the take it marks is in the library.
  const hasTake = data && data.takeMarked === takeMarked ? data.takes.length > 0 : takeMarked;
  const checklist = firstRunHydrated ? checklistView(firstRunFlags, hasTake) : null;
  const focused = useIsFocused();
  const dataWiped = useSession((s) => s.dataWiped);
  // Delete all is back on Home: every screen it removed has gone, so leave guards ask again. Also when
  // Home was already in focus as it ended (nothing left to dismiss, so no focus change): the lists
  // shown were loaded before the delete finished, so they load again.
  useEffect(() => {
    if (!focused || !dataWiped) return;
    useSession.getState().clearDataWiped();
    reload();
  }, [focused, dataWiped, reload]);
  // Only scripts with text or a typed title count as "written": a blank one the editor is about to
  // discard (Create › Blank, then Back) may still be in this load, or left over from an earlier launch.
  const scriptCount = data?.scripts.filter(hasUserContent).length ?? 0;
  const takeCount = data?.takes.length ?? 0;
  // Only while Home is in view: a take saved under it is refreshed right away (takesVersion), and
  // reconciling then would mark the first take silently before the Take screen tracks it.
  useEffect(() => {
    if (focused && data && firstRunHydrated) useFirstRun.getState().reconcile({ scripts: scriptCount, takes: takeCount });
  }, [focused, data, firstRunHydrated, scriptCount, takeCount]);
  // Each recent script's estimate reads its whole body: worked out once per load or pace change, not
  // twice per script on every render (focus and blur re-render Home).
  const durations = useMemo(
    () => new Map(data?.scripts.map((s) => [s.id, `~${formatDuration(estimateSpeakingSeconds(s.body, paceWpm))}`])),
    [data, paceWpm],
  );

  // One screen and one script per tap, however fast the taps.
  const once = useSingleFlight();
  // The SafeAreaView keeps only the top edge; the scroll content clears the bottom inset itself
  // (navigation bar on edge-to-edge Android, home indicator on iPhone) so it still scrolls behind it.
  const insets = useSafeAreaInsets();

  // "Get started" swaps the welcome screen for Home with no screen change, so a screen reader is moved to
  // Home's title (the button it was on is gone). Not on an ordinary start. As in Sheet.
  const titleRef = useRef<ComponentRef<typeof View>>(null);
  const welcomed = useRef(!onboardingDone);
  useEffect(() => {
    if (!onboardingDone || !welcomed.current) return;
    welcomed.current = false;
    const timer = setTimeout(() => {
      if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
    }, 350);
    return () => clearTimeout(timer);
  }, [onboardingDone]);

  // First run: the welcome screen is drawn here, not reached with a <Redirect>. A redirect draws nothing
  // until its navigation lands, and on one iOS simulator start it never showed (blank for over 90 s).
  if (!onboardingDone) return <Onboarding />;

  const trySample = async () => {
    const repos = await getRepositories();
    const s = await repos.scripts.create(sampleScriptFor(currentLanguage()));
    track({ name: 'script_created', source: 'sample' });
    useFirstRun.getState().complete('firstScriptCreated');
    // A device language without a UI dictionary (it-IT) gives an English sample while Voice Follow and
    // captions listen in Italian: Prepare explains that for this sample (it compares with the live
    // speech language, so the note goes once Speech language is changed). Not stored with the script.
    const sampleLang = sampleLanguageFor(currentLanguage());
    const mismatch = sampleLang !== baseLanguage(useSettings.getState().speechLocale);
    router.push(mismatch ? `/prepare/${s.id}?sampleLang=${sampleLang}` : `/prepare/${s.id}`);
  };

  const checklistAction = (step: ChecklistStep) => {
    const script = data?.scripts[0];
    const take = data?.takes[0];
    if (step === 'record' && script) return router.push(`/prepare/${script.id}`);
    if (step === 'export' && take) return router.push(`/take/${take.id}`);
    if (step === 'export') return router.push('/takes');
    router.push('/create');
  };

  const empty = data && data.scripts.length === 0 && data.takes.length === 0;

  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]} edges={['top']}>
      <View style={styles.topBar}>
        <View ref={titleRef} accessible accessibilityRole="header" accessibilityLabel={APP_NAME}>
          <Text variant="title">{APP_NAME}</Text>
        </View>
        <View style={styles.row}>
          <IconButton testID="home-takes" icon="film-outline" label={t('home.takes')} onPress={once(() => router.push('/takes'), 'open_takes')} />
          <IconButton testID="home-settings" icon="settings-outline" label={t('home.settings')} onPress={once(() => router.push('/settings'), 'open_settings')} />
        </View>
      </View>
      <ScrollView testID="home-scroll" contentContainerStyle={[styles.content, { paddingHorizontal: spacing.lg + gutter, paddingBottom: spacing.lg + insets.bottom }]}>
        <Pressable
          testID="home-create"
          accessibilityRole="button"
          accessibilityLabel={t('home.create')}
          accessibilityHint={t('home.createHint')}
          onPress={once(() => router.push('/create'), 'open_create')}
          style={({ pressed }) => [styles.hero, { backgroundColor: colors.primary, opacity: pressed ? 0.9 : 1 }]}
        >
          <View style={styles.heroIcon} {...decorative}>
            <Ionicons name="videocam" size={28} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <Text variant="title" color="#fff">
              {t('home.create')}
            </Text>
            {/* Full onPrimary: 85 % white on the violet was 3.6:1, below AA for body text. */}
            <Text variant="callout" color={colors.onPrimary}>
              {t('home.createHint')}
            </Text>
          </View>
          <Ionicons {...decorative} name="arrow-forward" size={24} color="#fff" style={flipInRtl()} />
        </Pressable>

        {checklist ? (
          <FirstRunChecklist
            view={checklist}
            focused={focused}
            onAction={once(checklistAction, 'checklist_action')}
            onHide={() => useFirstRun.getState().dismiss('checklistHidden', 'checklist_hidden')}
          />
        ) : null}

        {loadError && !data ? (
          // The library could not be read (e.g. storage error): say so instead of an empty Home.
          <Card>
            <Text variant="callout" accessibilityLiveRegion="polite">
              {t('errors.generic')}
            </Text>
            <Button testID="home-load-retry" label={t('common.retry')} variant="secondary" onPress={reload} />
          </Card>
        ) : null}

        {recoveredTakes > 0 ? (
          <Card
            testID="home-recovered"
            onPress={once(() => {
              useSession.getState().dismissRecovered();
              router.push('/takes');
            }, 'open_recovered')}
            accessibilityLabel={t('home.recovered', { n: recoveredTakes })}
          >
            <View style={styles.takeRow}>
              <Ionicons name="medkit-outline" size={22} color={colors.warning} />
              <Text variant="callout" style={styles.flex} accessibilityLiveRegion="polite">
                {t('home.recovered', { n: recoveredTakes })}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} style={flipInRtl()} />
            </View>
          </Card>
        ) : null}

        {/* With the 3-step card on screen, a second "your first video" block only repeats it: keep the
            sample as a quiet alternative to writing a script. */}
        {empty && checklist ? (
          <Button testID="home-try-sample" label={t('home.trySample')} variant="ghost" icon="play" onPress={once(trySample, 'create_sample')} />
        ) : empty ? (
          <EmptyState
            icon="sparkles-outline"
            title={t('home.emptyTitle')}
            body={t('home.emptyBody')}
            action={<Button testID="home-try-sample" label={t('home.trySample')} variant="secondary" icon="play" onPress={once(trySample, 'create_sample')} />}
          />
        ) : null}

        {data && data.scripts.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text variant="headline" accessibilityRole="header">
                {t('home.recentScripts')}
              </Text>
              <Button testID="home-see-all-scripts" label={t('home.seeAll')} variant="ghost" onPress={once(() => router.push('/scripts'), 'open_scripts')} />
            </View>
            {data.scripts.map((s) => (
              // The record shortcut sits beside the card, not inside it: a button nested in an accessible
              // card is unreachable for VoiceOver/TalkBack.
              <View key={s.id} style={styles.scriptRow}>
                <Card testID="home-script-item" style={styles.flex} onPress={once(() => router.push(`/scripts/${s.id}`), 'open_script')} accessibilityLabel={`${s.title}, ${durations.get(s.id)}`} accessibilityHint={t('a11y.openScriptHint')}>
                  <Text variant="headline" numberOfLines={1}>
                    {s.title}
                  </Text>
                  <Text muted numberOfLines={2}>
                    {s.body}
                  </Text>
                  <Text variant="caption" muted>
                    {durations.get(s.id)}
                  </Text>
                </Card>
                {s.body.trim() ? (
                  <IconButton
                    testID="home-script-record"
                    icon="videocam"
                    label={t('home.recordScript', { title: s.title })}
                    color="#fff"
                    background={colors.record}
                    onPress={once(() => router.push(`/prepare/${s.id}`), 'open_prepare')}
                  />
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {data && data.takes.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text variant="headline" accessibilityRole="header">
                {t('home.recentTakes')}
              </Text>
              <Button testID="home-see-all-takes" label={t('home.seeAll')} variant="ghost" onPress={once(() => router.push('/takes'), 'open_takes')} />
            </View>
            {data.takes.map((r) => {
              // A recovered take whose file could not be read has no meaningful length ("0:00"): say
              // it can't be played instead, as the Take screen does.
              const unreadable = isUnreadableRecovered(r);
              const lengthText = unreadable ? t('preview.unplayable') : formatClock(r.durationMs);
              return (
                <Card key={r.id} testID="home-take-item" onPress={once(() => router.push(`/take/${r.id}`), 'open_take')} accessibilityLabel={[r.scriptTitle, formatDateTime(r.createdAt), lengthText, r.hasCues ? t('takes.captioned') : null].filter(Boolean).join(', ')}>
                  <View style={styles.takeRow}>
                    <View style={[styles.thumb, { backgroundColor: colors.surfaceRaised }]}>
                      <Ionicons name={unreadable ? 'alert-circle-outline' : 'play'} size={18} color={colors.text} />
                    </View>
                    <View style={styles.flex}>
                      {r.scriptTitle ? (
                        <Text testID="home-take-script" variant="callout" numberOfLines={1} style={contentTextStyle(r.scriptTitle)}>
                          {r.scriptTitle}
                        </Text>
                      ) : null}
                      <Text variant={r.scriptTitle ? 'caption' : 'callout'} muted={!!r.scriptTitle}>
                        {formatDateTime(r.createdAt)}
                      </Text>
                      <Text variant="caption" muted>
                        {lengthText}
                        {r.hasCues ? ` · ${t('takes.captioned')}` : ''}
                      </Text>
                    </View>
                  </View>
                </Card>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row' },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.sm, ...readable },
  content: { padding: spacing.lg, gap: spacing.xl },
  hero: { borderRadius: radius.xl, padding: spacing.xl, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, minHeight: 112 },
  heroIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  section: { gap: spacing.md },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  takeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  scriptRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  thumb: { width: 44, height: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
});
