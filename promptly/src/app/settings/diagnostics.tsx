/**
 * Hidden diagnostics screen for device testing: tap the version text in
 * Settings 5 times, or open camfident://settings/diagnostics. Shows device
 * facts and feature decisions, the recent error log and per-device test
 * overrides, and copies a plain-text report (no user content) to paste into a
 * chat with Claude.
 */
import * as Clipboard from "expo-clipboard";
import { Redirect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import { Button } from "../../components/Button";
import { ListRow } from "../../components/ListRow";
import { Screen } from "../../components/Screen";
import { Section } from "../../components/Section";
import { Segmented } from "../../components/Segmented";
import { Text } from "../../components/Text";
import {
  summarize,
  type SelfTestCheck,
} from "../../features/diagnostics/mediaSelfTest";
import {
  formatDiagnosticsReport,
  type DiagnosticsData,
} from "../../features/diagnostics/report";
import { diagnosticsUnlocked } from "../../features/diagnostics/tapUnlock";
import type { IosVoiceFollowAudio } from "../../features/platform/audioStrategy";
import type { Support } from "../../features/platform/support";
import { useAnnounce } from "../../hooks/useAnnounce";
import { formatDateTime, t, type TKey } from "../../localization/i18n";
import { ltrIsolate } from "../../localization/layoutDirection";
import { aiAvailable } from "../../services/ai";
import { config } from "../../services/config";
import { collectDiagnostics } from "../../services/diagnostics";
import {
  runMediaSelfTest,
  type SelfTestResult,
} from "../../services/mediaSelfTest";
import { diagnosticsLog } from "../../services/diagnosticsLog";
import {
  burnInOverrideAllowed,
  useDiagnosticsOverrides,
  type FlagOverride,
} from "../../services/diagnosticsOverrides";
import { useSettings } from "../../state/settings";
import { spacing } from "../../theme/tokens";

type StrategyChoice = "default" | IosVoiceFollowAudio;
type SelfTestStep = "prepare" | "burnIn" | "mux" | "audio";

// The detail is untranslated English with sizes, arrows and "ms": isolated LTR so a Hebrew or
// Arabic label cannot reorder it ('1080×1920' shown as '1920×1080').
const renderCheck = (c: SelfTestCheck) => (
  <Text key={c.id} testID={`selftest-${c.id}`} variant="caption" muted={c.ok}>
    {`${!c.ok ? "✗" : c.skipped ? "–" : "✓"} ${t(`diagnostics.selfTest.check.${c.id}`)}: ${ltrIsolate(c.detail)}`}
  </Text>
);
const yn = (b: boolean) => (b ? t("diagnostics.yes") : t("diagnostics.no"));
const supportText = (s: Support) =>
  s.ok ? t("diagnostics.supported") : t(`support.${s.reason}`);
const onOff = (b: boolean) => (b ? t("common.on") : t("common.off"));
const FLAG_LABELS: Record<string, TKey> = {
  voiceFollow: "diagnostics.voiceFollow",
  captions: "diagnostics.captions",
  burnIn: "diagnostics.burnIn",
  aiStudio: "diagnostics.aiStudio",
};

export default function Diagnostics() {
  // Hooks below must run in the same order on every render, so the gate is a wrapper.
  if (!diagnosticsUnlocked()) return <Redirect href="/settings" />;
  return <DiagnosticsScreen />;
}

function DiagnosticsScreen() {
  const speechLocale = useSettings((s) => s.speechLocale);
  const iosVfAudio = useDiagnosticsOverrides((s) => s.iosVoiceFollowAudio);
  const burnIn = useDiagnosticsOverrides((s) => s.burnIn);
  const integrityHeaders = useDiagnosticsOverrides((s) => s.integrityHeaders);
  const setOverrides = useDiagnosticsOverrides((s) => s.set);
  const resetOverrides = useDiagnosticsOverrides((s) => s.reset);
  const [data, setData] = useState<DiagnosticsData | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useAnnounce(notice);

  const [revision, setRevision] = useState(0);
  const [selfTest, setSelfTest] = useState<{
    running: boolean;
    step: SelfTestStep | null;
    result: SelfTestResult | null;
  }>({
    running: false,
    step: null,
    result: null,
  });
  const refresh = useCallback(() => setRevision((r) => r + 1), []);

  // Re-read after every override change so decisions on screen match what the next take uses.
  useEffect(() => {
    let alive = true;
    collectDiagnostics(speechLocale).then(
      (d) => alive && setData(d),
      // Each fact is read defensively; a total failure leaves the previous data on screen.
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [speechLocale, iosVfAudio, burnIn, integrityHeaders, revision]);

  const copy = async () => {
    // Cleared first so a second copy is announced again (same text would be skipped as a repeat).
    setNotice(null);
    try {
      const fresh = await collectDiagnostics(speechLocale);
      setData(fresh);
      const report = formatDiagnosticsReport(fresh);
      // The self-test result (numbers only, no user content) rides along when it was run.
      await Clipboard.setStringAsync(
        selfTest.result ? `${report}\n\n${selfTest.result.text}` : report,
      );
      setNotice(t("diagnostics.copied"));
    } catch {
      setNotice(t("diagnostics.copyFailed"));
    }
  };

  const runSelfTest = async () => {
    setSelfTest({ running: true, step: "prepare", result: null });
    try {
      const result = await runMediaSelfTest((step) =>
        setSelfTest((st) => ({ ...st, step })),
      );
      setSelfTest({ running: false, step: null, result });
      // Copy uses the same text, so a tester can paste it with the rest of the report.
      setNotice(
        summarize(result.checks).ok
          ? t("diagnostics.selfTest.passed")
          : t("diagnostics.selfTest.failed"),
      );
    } catch (e) {
      setSelfTest({
        running: false,
        step: null,
        result: { checks: [], text: String(e) },
      });
      setNotice(t("diagnostics.selfTest.failed"));
    }
  };

  const strategy: StrategyChoice = iosVfAudio ?? "default";
  const selfSummary = selfTest.result
    ? summarize(selfTest.result.checks)
    : null;

  return (
    <Screen>
      <Text variant="caption" muted>
        {t("diagnostics.intro")}
      </Text>
      <Button
        testID="diagnostics-copy"
        label={t("diagnostics.copy")}
        icon="copy-outline"
        onPress={() => void copy()}
      />
      {notice ? (
        <Text
          testID="diagnostics-notice"
          variant="caption"
          center
          accessibilityLiveRegion="polite"
        >
          {notice}
        </Text>
      ) : null}

      <Section title={t("diagnostics.selfTest.title")}>
        <Text variant="caption" muted>
          {t("diagnostics.selfTest.intro")}
        </Text>
        <Button
          testID="selftest-run"
          label={
            selfTest.running
              ? t(`diagnostics.selfTest.step.${selfTest.step ?? "prepare"}`)
              : t("diagnostics.selfTest.run")
          }
          icon="flask-outline"
          variant="secondary"
          disabled={selfTest.running}
          onPress={() => void runSelfTest()}
        />
        {selfTest.result && selfSummary ? (
          <View>
            {/* Separate IDs for pass and fail so E2E can wait for either without reading translated text. */}
            <Text
              testID={selfSummary.ok ? "selftest-pass" : "selftest-fail"}
              variant="callout"
              accessibilityLiveRegion="polite"
            >
              {selfSummary.ok
                ? t("diagnostics.selfTest.summaryOk", { n: selfSummary.passed })
                : t("diagnostics.selfTest.summaryFail", {
                    n: selfSummary.failed,
                    total: selfSummary.passed + selfSummary.failed,
                  })}
            </Text>
            {selfTest.result.checks
              .filter((c) => !c.reportOnly)
              .map(renderCheck)}
            {/* Not counted in the summary above (no CI record yet). */}
            {selfTest.result.checks.some((c) => c.reportOnly) ? (
              <Text testID="selftest-report-only" variant="caption" muted>
                {t("diagnostics.selfTest.reportOnly")}
              </Text>
            ) : null}
            {selfTest.result.checks
              .filter((c) => c.reportOnly)
              .map(renderCheck)}
          </View>
        ) : null}
      </Section>

      <Section title={t("diagnostics.testing")}>
        {/* The audio strategy only applies on iOS; Android always records audio separately. */}
        {Platform.OS === "ios" ? (
          <>
            <Text variant="callout">{t("diagnostics.iosVfAudio")}</Text>
            <Segmented<StrategyChoice>
              accessibilityLabel={t("diagnostics.iosVfAudio")}
              value={strategy}
              onChange={(v) =>
                void setOverrides({
                  iosVoiceFollowAudio: v === "default" ? null : v,
                })
              }
              options={[
                {
                  value: "default",
                  label: t("diagnostics.strategyDefault", {
                    v:
                      config.iosVoiceFollowAudio === "separate"
                        ? t("diagnostics.strategySeparate")
                        : t("diagnostics.strategyShared"),
                  }),
                  testID: "diagnostics-vf-default",
                },
                {
                  value: "shared",
                  label: t("diagnostics.strategyShared"),
                  testID: "diagnostics-vf-shared",
                },
                {
                  value: "separate",
                  label: t("diagnostics.strategySeparate"),
                  testID: "diagnostics-vf-separate",
                },
              ]}
            />
            <Text variant="caption" muted style={styles.hint}>
              {t("diagnostics.iosVfAudioHint")}
            </Text>
          </>
        ) : null}
        {/* Internal builds only (EXPO_PUBLIC_DIAGNOSTICS_OVERRIDES=on); store builds ignore the override. */}
        {burnInOverrideAllowed() ? (
          <>
            <Text variant="callout">{t("diagnostics.burnInOverride")}</Text>
            <Segmented<FlagOverride>
              accessibilityLabel={t("diagnostics.burnInOverride")}
              value={burnIn}
              onChange={(v) => void setOverrides({ burnIn: v })}
              options={[
                {
                  value: "default",
                  label: t("diagnostics.overrideDefault"),
                  testID: "diagnostics-burnin-default",
                },
                {
                  value: "on",
                  label: t("common.on"),
                  testID: "diagnostics-burnin-on",
                },
                {
                  value: "off",
                  label: t("common.off"),
                  testID: "diagnostics-burnin-off",
                },
              ]}
            />
            <Text variant="caption" muted style={styles.hint}>
              {t("diagnostics.burnInHint")}
            </Text>
          </>
        ) : null}
        {/* Only AI requests read this override, so it does nothing in a build without AI. */}
        {aiAvailable() ? (
          <ListRow
            testID="diagnostics-integrity"
            title={t("diagnostics.integrity")}
            subtitle={t("diagnostics.integrityHint")}
            toggle={{
              value: integrityHeaders,
              onChange: (v) => void setOverrides({ integrityHeaders: v }),
            }}
          />
        ) : null}
        <ListRow
          testID="diagnostics-reset"
          icon="refresh-outline"
          title={t("diagnostics.resetOverrides")}
          onPress={() => void resetOverrides()}
        />
      </Section>

      {data ? (
        <View testID="diagnostics-facts">
          <Section title={t("diagnostics.app")}>
            <ListRow
              title={t("diagnostics.version")}
              value={data.app.version}
            />
            <ListRow title={t("diagnostics.build")} value={data.app.build} />
            <ListRow
              title={t("diagnostics.runtime")}
              subtitle={data.app.runtime}
            />
          </Section>

          <Section title={t("diagnostics.device")}>
            <ListRow
              title={t("diagnostics.os")}
              value={`${data.os.name} ${data.os.version}`}
            />
            {data.device.os === "android" ? (
              <ListRow
                title={t("diagnostics.androidApi")}
                value={String(data.device.androidApiLevel)}
              />
            ) : null}
            <ListRow
              title={t("diagnostics.recognizer")}
              value={yn(data.device.recognitionAvailable)}
            />
            <ListRow
              title={t("diagnostics.onDevice")}
              value={yn(data.device.onDeviceRecognition)}
            />
            <ListRow
              title={t("diagnostics.persistAudio")}
              value={yn(data.device.recognizerCanPersistAudio)}
            />
            <ListRow
              title={t("diagnostics.mediaModule")}
              value={yn(data.device.mediaModuleAvailable)}
            />
            <ListRow
              title={t("diagnostics.remoteKeys")}
              value={yn(data.device.remoteKeys)}
            />
          </Section>

          <Section title={t("diagnostics.support")}>
            <ListRow
              testID="diagnostics-support-vf"
              title={t("diagnostics.voiceFollow")}
              subtitle={supportText(data.support.voiceFollow)}
            />
            <ListRow
              title={t("diagnostics.captions")}
              subtitle={supportText(data.support.captions)}
            />
            <ListRow
              testID="diagnostics-support-burnin"
              title={t("diagnostics.burnIn")}
              subtitle={supportText(data.support.burnIn)}
            />
            <ListRow
              testID="diagnostics-vf-audio"
              title={t("diagnostics.vfAudio")}
              value={
                data.voiceFollowAudio.plan.separateAudio
                  ? t("diagnostics.vfAudioSeparate")
                  : t("diagnostics.vfAudioShared")
              }
              subtitle={t(
                `diagnostics.planReasons.${data.voiceFollowAudio.plan.reason}`,
              )}
            />
          </Section>

          <Section title={t("diagnostics.locales")}>
            <Text>
              {t("diagnostics.localeCurrent", {
                l: data.speechLocales.current,
              })}
            </Text>
            {data.speechLocales.error ? (
              <Text variant="caption" muted>
                {t("diagnostics.localesError")}
              </Text>
            ) : (
              <>
                {!data.speechLocales.supported.includes(
                  data.speechLocales.current,
                ) ? (
                  <Text variant="caption">
                    {t("diagnostics.localeNotSupported")}
                  </Text>
                ) : null}
                <Text variant="caption" muted testID="diagnostics-locales">
                  {t("diagnostics.localeSupported", {
                    n: data.speechLocales.supported.length,
                    list: data.speechLocales.supported.join(", "),
                  })}
                </Text>
                <Text variant="caption" muted>
                  {data.speechLocales.installed.length
                    ? t("diagnostics.localeInstalled", {
                        n: data.speechLocales.installed.length,
                        list: data.speechLocales.installed.join(", "),
                      })
                    : t("diagnostics.localeInstalledNone")}
                </Text>
              </>
            )}
          </Section>

          <Section title={t("diagnostics.flags")}>
            {Object.keys(data.flags.build).map((k) => (
              <ListRow
                key={k}
                title={FLAG_LABELS[k] ? t(FLAG_LABELS[k]) : k}
                subtitle={t("diagnostics.flagValue", {
                  build: onOff(!!data.flags.build[k]),
                  now: onOff(!!data.flags.effective[k]),
                })}
              />
            ))}
          </Section>

          <Section title={t("diagnostics.services")}>
            <ListRow
              title={t("diagnostics.purchases")}
              value={yn(data.services.purchasesConfigured)}
            />
            <ListRow
              title={t("diagnostics.aiUrl")}
              value={
                data.services.aiBaseUrlSet
                  ? t("diagnostics.set")
                  : t("diagnostics.notSet")
              }
            />
          </Section>

          <Section title={t("diagnostics.errors")}>
            {data.errors.length === 0 ? (
              <Text variant="caption" muted>
                {t("diagnostics.errorsEmpty")}
              </Text>
            ) : (
              [...data.errors].reverse().map((e, i) => (
                <Text
                  key={`${e.at}-${i}`}
                  variant="caption"
                  testID="diagnostics-error"
                >
                  {formatDateTime(e.at)} · {e.source} · {e.code}
                  {e.message ? ` — ${e.message}` : ""}
                </Text>
              ))
            )}
            {data.errors.length > 0 ? (
              <ListRow
                testID="diagnostics-clear-errors"
                icon="trash-outline"
                title={t("diagnostics.clearErrors")}
                onPress={() => void diagnosticsLog.clear().then(refresh)}
              />
            ) : null}
          </Section>
        </View>
      ) : (
        <Text muted center>
          {t("common.loading")}
        </Text>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hint: { paddingBottom: spacing.sm },
});
