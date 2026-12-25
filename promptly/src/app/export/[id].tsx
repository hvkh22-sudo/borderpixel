import * as Clipboard from "expo-clipboard";
import Ionicons from "@expo/vector-icons/Ionicons";
import { File } from "expo-file-system";
import * as MediaLibrary from "expo-media-library";
import { router, useLocalSearchParams } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, View } from "react-native";

import { decorative } from "../../components/a11y";
import { DelayedLoading } from "../../components/DelayedLoading";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { ListRow } from "../../components/ListRow";
import { Screen } from "../../components/Screen";
import { Text } from "../../components/Text";
import { burnInPayload } from "../../features/captions/burnIn";
import { hasCaptionText, toSrt } from "../../features/captions/captions";
import { checkFeature } from "../../features/monetization/entitlements";
import { videoShareType } from "../../features/recording/fileType";
import { captionPlainText, srtFileName } from "../../features/takes/takeFiles";
import {
  shouldShowPendingUpgradeMoment,
  shouldShowUpgradeMoment,
  upgradeMomentBody,
} from "../../features/onboarding/firstRun";
import { useAnnounce } from "../../hooks/useAnnounce";
import { useSingleFlight } from "../../hooks/useSingleFlight";
import { t } from "../../localization/i18n";
import { track } from "../../services/analytics";
import { support } from "../../services/deviceSupport";
import { logDiagnostic } from "../../services/diagnosticsLog";
import { getRepositories } from "../../services/db";
import { exportsDir, recordingFile } from "../../services/files";
import { PromptlyMedia, type Job } from "../../services/nativeMedia";
import { isCancelledError, isInterruptedError } from "../../services/nativeMediaErrors";
import { useAccess } from "../../state/access";
import { noteExportForReview } from "../../services/storeReview";
import { useFirstRun } from "../../state/firstRun";
import { useSettings } from "../../state/settings";
import type { Recording } from "../../storage/repositories";
import { useTheme } from "../../theme/ThemeProvider";
import { spacing } from "../../theme/tokens";
import { recognizerSettled, useRecheckUntil } from "../../hooks/useRecheckUntil";

type Status =
  | { kind: "idle" }
  | { kind: "rendering"; progress: number }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const recognizerFeaturesSettled = () =>
  recognizerSettled(support.voiceFollow()) && recognizerSettled(support.captions());

/**
 * Android 11+ (API 30): expo-media-library inserts the app's own video into MediaStore with no
 * permission check (AssetModernFactory), so asking would only show the broad storage dialog on
 * API 30-32, and its denial would block a save that needs no permission. Android 10 and below
 * (AssetLegacyFactory) require the write permission; iOS needs Photos add access.
 */
const savesWithoutPermission = () =>
  Platform.OS === "android" && typeof Platform.Version === "number" && Platform.Version >= 30;

export default function ExportScreen() {
  useRecheckUntil(recognizerFeaturesSettled);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  // undefined while loading, null when the take does not exist (deleted, or a stale link).
  const [rec, setRec] = useState<Recording | null | undefined>(undefined);
  /** The take's script title, for a readable SRT file name (B113); null without a script. */
  const [scriptTitle, setScriptTitle] = useState<string | null>(null);
  const [photosBlocked, setPhotosBlocked] = useState(false);
  const [burnIn, setBurnIn] = useState(false);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const jobRef = useRef<Job<string> | null>(null);
  /** Set when the user cancels a burn-in, whose job then rejects; that is not a failure. */
  const cancelledRef = useRef(false);
  /**
   * Set when the app leaves the foreground while captions render: iOS stops the render then
   * (AVError.operationInterrupted), so its failure gets a message that says why.
   */
  const leftDuringRenderRef = useRef(false);
  /** One export at a time: a quick double tap must not save two copies to Photos. */
  const runningRef = useRef(false);
  const [running, setRunning] = useState(false);
  const [upgradeMoment, setUpgradeMoment] = useState(false);
  /**
   * False once the sheet is closed. A Photos save or a share sheet can finish after that, and the
   * upgrade note must not be marked seen when nobody saw it.
   */
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // One paywall per tap: the note hides on the first tap, but a double tap lands before it does.
  const once = useSingleFlight();
  const openPaywall = once(() => {
    setUpgradeMoment(false);
    track({ name: "first_run_step", step: "upgrade_moment_opened" });
    router.push("/paywall?trigger=firstExport");
  }, "open_paywall");
  const burnInSupport = support.burnIn();
  const burnInAvailable = burnInSupport.ok;
  // Where captions cannot be made, the take screen offers no "Add captions" to point to.
  const captionsOk = support.captions().ok;
  // The upgrade note names only Pro benefits that work here, and is skipped when none does.
  const upgradeBody = upgradeMomentBody({
    voiceFollow: support.voiceFollow().ok,
  });
  const access = useAccess((s) => s.access);
  const usage = useAccess((s) => s.usage);
  const wordHighlight = useSettings((s) => s.captionWordHighlight);
  const highlightOn =
    wordHighlight &&
    checkFeature("captionWordHighlight", access, usage).allowed;

  useEffect(() => {
    void getRepositories()
      .then(async (r) => {
        const x = await r.recordings.get(id);
        // Only names the SRT file: a failed read falls back to "captions".
        const script = x?.scriptId ? await r.scripts.get(x.scriptId).catch(() => null) : null;
        return { x, title: script?.title ?? null };
      })
      .then(({ x, title }) => {
        setScriptTitle(title);
        setRec(x ?? null);
        // Captions saved empty (every cue deleted, or every text cleared) are no captions: nothing to burn in.
        if (hasCaptionText(x?.cues) && burnInAvailable) setBurnIn(true);
      })
      .catch((e: unknown) => {
        logDiagnostic("storage", "export_load_failed", e);
        setRec(null);
      });
    return () => jobRef.current?.cancel();
  }, [id, burnInAvailable]);

  // Progress is announced in 25 % steps (a live region on the percentage would speak every update);
  // the final status text is a live region on Android and announced on iOS.
  const milestone =
    status.kind === "rendering" ? Math.floor(status.progress * 4) * 25 : null;
  useAnnounce(
    milestone === null ? null : t("export.rendering", { p: milestone }),
    "all",
  );
  useAnnounce(
    status.kind === "done" || status.kind === "error" ? status.message : null,
  );

  // Only remembered, never cancelled: Android can finish the render in the background.
  const rendering = status.kind === "rendering";
  useEffect(() => {
    if (!rendering) return;
    const sub = AppState.addEventListener("change", (next) => {
      if (next !== "active") leftDuringRenderRef.current = true;
    });
    return () => sub.remove();
  }, [rendering]);

  // Own title instead of the native sheet header: on iOS the header covered the top of this sheet
  // (the first line was hidden under it, CI flow 14), as it did on the Create sheet.
  const title = (
    <Text variant="headline" accessibilityRole="header" center>
      {t("export.title")}
    </Text>
  );

  if (rec === undefined)
    return (
      <Screen>
        {title}
        <DelayedLoading />
      </Screen>
    );
  if (rec === null) {
    return (
      <Screen>
        {title}
        <Text center accessibilityLiveRegion="polite">
          {t("preview.notFound")}
        </Text>
        <Button
          testID="export-not-found-back"
          label={t("common.back")}
          variant="secondary"
          onPress={() => router.back()}
        />
      </Screen>
    );
  }
  const source = recordingFile(rec.fileName);
  const hasCaptions = hasCaptionText(rec.cues);

  /** Returns the file to export: original, or a captioned copy (original untouched). */
  const prepareVideo = async (): Promise<string> => {
    if (!burnIn || !hasCaptions || !burnInAvailable) return source.uri;
    const payload = burnInPayload(
      rec.cues!,
      rec.captionStyle ?? "clean",
      rec.captionPosition,
      highlightOn,
    );
    setStatus({ kind: "rendering", progress: 0 });
    const job = PromptlyMedia.burnInCaptions(
      source.uri,
      payload.cues,
      payload.style,
      // A late progress event must not bring the progress bar back after Cancel.
      (progress) => {
        if (!cancelledRef.current) setStatus({ kind: "rendering", progress });
      },
    );
    jobRef.current = job;
    return job.promise;
  };

  /**
   * Every successful export: the first-run milestone, and once ever the upgrade note. An export that
   * finishes after the sheet closed still counts, but its note is kept pending for the next export
   * made with the sheet open (if the user still has no Pro then). Only a verified export (the
   * video is in Photos) counts toward the store rating ask: expo-sharing resolves shareAsync even
   * when the share sheet is closed without sharing, so a share might not be an export at all.
   */
  const exported = (verified: boolean) => {
    const before = useFirstRun.getState().flags;
    const isPro = useAccess.getState().access.isPro;
    useFirstRun.getState().complete("firstExport");
    const due =
      !!upgradeBody &&
      (shouldShowUpgradeMoment(before, isPro) ||
        shouldShowPendingUpgradeMoment(before, isPro));
    if (due && !mountedRef.current) {
      useFirstRun.getState().dismiss("upgradeMomentPending");
    } else if (due) {
      setUpgradeMoment(true);
      useFirstRun
        .getState()
        .dismiss("upgradeMomentSeen", "upgrade_moment_shown");
      return; // one ask per moment: no rating prompt on top of the upgrade note
    }
    if (verified) void noteExportForReview();
  };

  const run = async (action: "photos" | "share") => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setPhotosBlocked(false);
    cancelledRef.current = false;
    // Reset before anything can throw: a stale flag from an earlier render must not label this
    // attempt's failure as a stopped render.
    leftDuringRenderRef.current = false;
    let uri: string | null = null;
    // A captioned copy is a full-size temporary file: removed once saved to Photos or abandoned.
    // A shared copy is kept (the receiving app may still be reading it) until launch cleanup.
    let keepCopy = false;
    // A failure past the burn-in (Photos, share sheet) is not a stopped render.
    let inRender = true;
    try {
      uri = await prepareVideo();
      inRender = false;
      // The burn-in can finish just as Cancel is tapped; the user asked for nothing to be saved.
      if (cancelledRef.current) {
        setStatus({ kind: "idle" });
        return;
      }
      // Past the burn-in nothing can be cancelled: drop the progress bar and its Cancel button,
      // which would otherwise claim to stop a save that still lands in Photos.
      setStatus({ kind: "idle" });
      if (action === "photos") {
        // Asked only when not already granted. A refusal is always requested (Android caches
        // "blocked" until a request result updates it), but the funnel event is only for a shown
        // prompt: the cached state said it could ask, or the answer differs from the cached block.
        const current = savesWithoutPermission() ? null : await MediaLibrary.getPermissionsAsync(true);
        if (current && !current.granted) {
          const perm = await MediaLibrary.requestPermissionsAsync(true);
          if (current.canAskAgain || perm.granted || perm.canAskAgain) {
            track({ name: "permission_result", permission: "photos", granted: perm.granted });
          }
          if (!perm.granted) {
            // Denied for good: only the system setting can change it.
            setPhotosBlocked(!perm.canAskAgain);
            setStatus({ kind: "error", message: t("export.photosPermission") });
            return;
          }
        }
        await MediaLibrary.Asset.create(uri);
        // The video is in Photos now: a failed bookkeeping write must not invite a duplicate save.
        await (await getRepositories()).recordings
          .markSavedToLibrary(rec.id)
          .catch((e: unknown) => logDiagnostic("export", "mark_saved", e));
        // The badge describes the take as it is now: a second tap would add a duplicate.
        setRec((cur) => (cur ? { ...cur, savedToLibrary: true } : cur));
        setStatus({ kind: "done", message: t("export.saved") });
      } else {
        keepCopy = true;
        setStatus({ kind: "idle" });
        await Sharing.shareAsync(uri, videoShareType(uri));
      }
      track({
        name: "export_completed",
        captions: burnIn && hasCaptions,
        kind: "video",
        destination: action === "photos" ? "photos" : "share",
      });
      exported(action === "photos");
    } catch (e) {
      if (cancelledRef.current || isCancelledError(e)) {
        setStatus({ kind: "idle" });
        return;
      }
      logDiagnostic(
        "export",
        burnIn && hasCaptions ? `video_burn_in_${action}` : `video_${action}`,
        e,
      );
      const interrupted = inRender && (isInterruptedError(e) || leftDuringRenderRef.current);
      setStatus({
        kind: "error",
        message: t(interrupted ? "export.interrupted" : "export.failed"),
      });
    } finally {
      if (uri && uri !== source.uri && !keepCopy) {
        try {
          new File(uri).delete();
        } catch {
          // Launch cleanup removes it later.
        }
      }
      runningRef.current = false;
      setRunning(false);
    }
  };

  const shareSrt = async () => {
    if (!rec.cues || !hasCaptions || runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setPhotosBlocked(false);
    // An earlier error (e.g. Photos access denied) must not outlive a successful SRT share.
    setStatus({ kind: "idle" });
    try {
      const f = new File(exportsDir(), srtFileName(scriptTitle, rec.createdAt));
      await f.write(toSrt(rec.cues));
      // No UTI: on iOS expo-sharing renames the shared file to the declared type's preferred
      // extension, and public.plain-text prefers "txt" (the app received "<name>.srt.txt").
      // With only the MIME type, iOS either knows no extension for it or knows "srt", and both
      // keep the original .srt file. Android uses the MIME type as the intent type.
      await Sharing.shareAsync(f.uri, { mimeType: "application/x-subrip" });
      track({ name: "export_completed", captions: true, kind: "srt", destination: "share" });
      exported(false);
    } catch (e) {
      logDiagnostic("export", "srt", e);
      setStatus({ kind: "error", message: t("export.failed") });
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  /** B113: the caption text as one paragraph, for the post description. */
  const copyCaptions = async () => {
    if (!rec.cues || !hasCaptions) return;
    setPhotosBlocked(false);
    // Cleared first so a second copy is announced again.
    setStatus({ kind: "idle" });
    try {
      await Clipboard.setStringAsync(captionPlainText(rec.cues));
      setStatus({ kind: "done", message: t("export.captionsCopied") });
    } catch (e) {
      logDiagnostic("export", "copy_captions", e);
      setStatus({ kind: "error", message: t("errors.generic") });
    }
  };

  const busy = status.kind === "rendering" || running;

  return (
    <Screen>
      {title}
      {rec.savedToLibrary ? (
        <View testID="export-saved-before" accessible accessibilityLabel={t("export.savedBefore")} style={styles.savedBefore}>
          <Ionicons {...decorative} name="checkmark-circle" size={18} color={colors.success} />
          <Text variant="callout" muted>
            {t("export.savedBefore")}
          </Text>
        </View>
      ) : null}
      {hasCaptions ? (
        burnInAvailable ? (
          <ListRow
            testID="export-burn-in"
            title={t("export.withCaptions")}
            // The render and the export_completed flag use the choice made at the start.
            toggle={{ value: burnIn, onChange: setBurnIn, disabled: busy }}
          />
        ) : (
          <Text variant="caption" muted>
            {t(
              // Off for the whole build (launch): not a limit of this phone, so do not say "on this device".
              !burnInSupport.ok && burnInSupport.reason === "flag_off"
                ? "export.withCaptionsUnavailableBuild"
                : "export.withCaptionsUnavailable",
            )}
          </Text>
        )
      ) : null}
      <View style={styles.actions}>
        <Button
          testID="export-save-photos"
          label={t("export.saveToPhotos")}
          icon="download-outline"
          onPress={() => run("photos")}
          disabled={busy}
        />
        <Button
          testID="export-share-video"
          label={t("export.shareVideo")}
          icon="share-outline"
          variant="secondary"
          onPress={() => run("share")}
          disabled={busy}
        />
        {/* A take that already has captions (e.g. restored from a backup) keeps its SRT anywhere. */}
        {hasCaptions || captionsOk ? (
          <Button
            testID="export-share-srt"
            label={t("export.shareSrt")}
            icon="document-text-outline"
            variant="secondary"
            onPress={shareSrt}
            disabled={!hasCaptions || busy}
          />
        ) : null}
        {hasCaptions ? (
          <Button
            testID="export-copy-captions"
            label={t("export.copyCaptions")}
            icon="copy-outline"
            variant="secondary"
            onPress={() => void copyCaptions()}
            disabled={busy}
          />
        ) : null}
        {!hasCaptions && captionsOk ? (
          <Text variant="caption" muted center>
            {t("export.noCaptions")}
          </Text>
        ) : null}
      </View>
      {status.kind === "rendering" ? (
        <View style={styles.actions}>
          <Text center {...decorative}>
            {t("export.rendering", { p: Math.round(status.progress * 100) })}
          </Text>
          <View
            testID="export-progress"
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t("export.title")}
            accessibilityValue={{
              min: 0,
              max: 100,
              now: Math.round(status.progress * 100),
            }}
            style={[styles.bar, { backgroundColor: colors.border }]}
          >
            <View
              style={[
                styles.fill,
                {
                  width: `${Math.round(status.progress * 100)}%`,
                  backgroundColor: colors.primary,
                },
              ]}
            />
          </View>
          <Button
            label={t("common.cancel")}
            variant="ghost"
            onPress={() => (
              (cancelledRef.current = true),
              jobRef.current?.cancel(),
              setStatus({ kind: "idle" })
            )}
          />
        </View>
      ) : status.kind !== "idle" ? (
        <Text
          testID="export-status"
          center
          color={status.kind === "error" ? colors.danger : colors.success}
          accessibilityLiveRegion="assertive"
        >
          {status.message}
        </Text>
      ) : null}
      {upgradeMoment && upgradeBody ? (
        <Card testID="export-upgrade-moment">
          <Text variant="headline">{t("export.upgradeTitle")}</Text>
          <Text muted>{t(upgradeBody)}</Text>
          <View style={styles.upgradeButtons}>
            <Button
              testID="export-upgrade-dismiss"
              label={t("export.upgradeLater")}
              variant="ghost"
              onPress={() => {
                setUpgradeMoment(false);
                track({
                  name: "first_run_step",
                  step: "upgrade_moment_dismissed",
                });
              }}
              style={styles.flex}
            />
            <Button
              testID="export-upgrade-open"
              label={t("export.upgradeSee")}
              variant="secondary"
              onPress={openPaywall}
              style={styles.flex}
            />
          </View>
        </Card>
      ) : null}
      {status.kind === "error" && photosBlocked ? (
        <Button
          testID="export-open-settings"
          label={t("common.openSettings")}
          variant="secondary"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      <Text variant="caption" muted center>
        {t("export.originalSafe")}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  upgradeButtons: { flexDirection: "row", gap: spacing.sm },
  actions: { gap: spacing.md },
  savedBefore: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs },
  bar: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6 },
});
