import { useEvent } from "expo";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { DelayedLoading } from "../../components/DelayedLoading";
import { Button } from "../../components/Button";
import { InlineTip } from "../../components/InlineTip";
import { notify } from "../../components/notify";
import { Screen } from "../../components/Screen";
import { Text } from "../../components/Text";
import { CaptionPreview } from "../../features/captions/CaptionPreview";
import { activeWordIndex, cueAt, hasCaptionText } from "../../features/captions/captions";
import { checkFeature } from "../../features/monetization/entitlements";
import {
  canRestoreAudio,
  pendingRestore,
  restoreTakeAudio,
  type RestoreAudioResult,
} from "../../features/recording/finalizeTake";
import { takeTip } from "../../features/onboarding/firstRun";
import { TakeReview, type TakeNoteGuard } from "../../features/recording/TakeReview";
import { isUnreadableRecovered } from "../../features/recording/unreadableTake";
import { useFocusData } from "../../hooks/useAsyncData";
import { useSingleFlight } from "../../hooks/useSingleFlight";
import { announce, useAnnounce } from "../../hooks/useAnnounce";
import { formatClock, formatDateTime, t } from "../../localization/i18n";
import { getRepositories } from "../../services/db";
import { support } from "../../services/deviceSupport";
import { logDiagnostic } from "../../services/diagnosticsLog";
import { preparePlaybackAudio } from "../../services/playbackAudio";
import { deleteRecordingFile, recordingFile } from "../../services/files";
import { useAccess } from "../../state/access";
import { useFirstRun } from "../../state/firstRun";
import { leaveGuardsOff, useSession } from "../../state/session";
import { useSettings } from "../../state/settings";
import { radius, spacing } from "../../theme/tokens";
import { recognizerSettled, useRecheckUntil } from "../../hooks/useRecheckUntil";

/** Re-read while the screen is open: the recognizer can report unavailable for a while (useRecheckUntil). */
const captionsSettled = () => recognizerSettled(support.captions());

export default function Take() {
  useRecheckUntil(captionsSettled);
  const { id, audioIssue, notice } = useLocalSearchParams<{
    id: string;
    audioIssue?: string;
    notice?: string;
  }>();
  // Reopened while a restore started here earlier is still merging: shown as restoring from the start.
  const [restoring, setRestoring] = useState(() => pendingRestore(id) != null);
  const [restored, setRestored] = useState(false);
  // A restore outlives the screen (Back mid-merge): its result is reported by the screen still open.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /**
   * While the take note could not be stored (e.g. a full phone), leaving is held: once the screen is
   * gone the note is not retried, so it would be lost silently. Same choices as the script editor:
   * Try again saves and leaves only when it worked, Discard leaves without the note (the take itself
   * is kept), Cancel stays (the automatic retry keeps going). Not asked once the take was deleted.
   */
  const [noteFailed, setNoteFailed] = useState(false);
  const noteGuard = useRef<TakeNoteGuard | null>(null);
  const deleted = useRef(false);
  usePreventRemove(noteFailed, ({ repeat }) => {
    if (deleted.current) {
      repeat();
      return;
    }
    const discard = () => {
      noteGuard.current?.discard();
      setNoteFailed(false);
      repeat();
    };
    // Delete all is returning to Home: the take is gone, there is nothing left to save into.
    if (leaveGuardsOff()) {
      discard();
      return;
    }
    Alert.alert(t("editor.unsavedLeaveTitle"), t("editor.unsavedLeaveBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("captions.discard"), style: "destructive", onPress: discard },
      {
        text: t("common.retry"),
        onPress: () =>
          void (noteGuard.current?.saveNow() ?? Promise.resolve(true)).then((ok) => {
            if (ok && mounted.current) {
              setNoteFailed(false);
              repeat();
            }
          }),
      },
    ]);
  });
  // Leaving the screen (Back, or a screen pushed over it): save the note now instead of waiting for
  // the debounce or the unmount, so the Takes list it returns to reloads with it (takesChanged).
  useFocusEffect(
    useCallback(
      () => () => {
        void noteGuard.current?.saveNow();
      },
      [],
    ),
  );
  // Recording leaves the iOS audio session playing through the earpiece.
  useFocusEffect(preparePlaybackAudio);
  // One captions editor / export screen per tap (two stacked caption editors could save over each other).
  const once = useSingleFlight();
  const { data, error, reload } = useFocusData(async () => {
    const repos = await getRepositories();
    const r = await repos.recordings.get(id);
    // Retake needs the script; a deleted one would open an empty prepare screen.
    const hasScript = r?.scriptId
      ? (await repos.scripts.get(r.scriptId)) != null
      : false;
    return { rec: r, hasScript };
  }, [id]);
  const rec = data?.rec ?? null;
  // Once per loaded take, not per render: playback re-renders this screen ten times a second.
  const file = useMemo(() => (rec ? recordingFile(rec.fileName) : null), [rec]);
  const exists = useMemo(() => file?.exists ?? false, [file]);
  // Reads the take's timing file: once per loaded take, like the file check above.
  const restorable = useMemo(
    () => !!rec?.audioMissing && canRestoreAudio(rec.fileName),
    [rec],
  );
  const player = useVideoPlayer(exists && file ? file.uri : null, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.1;
  });
  const time = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  // A file that cannot be read (cut off mid-write, corrupt) puts the player in 'error': without this
  // the screen showed a black player and still offered Captions and Export.
  const { status: playerStatus } = useEvent(player, "statusChange", {
    status: player.status,
  });
  // Recovery registers a take even when its file could not be read (no duration, no size): treated as
  // unplayable unless the player loads it after all. The file is kept; the user decides (Delete).
  const unreadableRecovered = !!rec && isUnreadableRecovered(rec);
  const unplayable =
    exists &&
    (playerStatus === "error" ||
      (unreadableRecovered && playerStatus !== "readyToPlay"));
  const playable = exists && !unplayable;
  const [frameWidth, setFrameWidth] = useState(300);
  const wordHighlight = useSettings((s) => s.captionWordHighlight);
  const access = useAccess((s) => s.access);
  const usage = useAccess((s) => s.usage);
  // Without burn-in (the launch build) captions leave the app only as an SRT file: the overlay is a
  // preview and says so; where captions are unsupported, Add captions is not offered at all.
  const burnInOk = support.burnIn().ok;
  const captionsOk = support.captions().ok;
  const highlightOn =
    burnInOk &&
    wordHighlight &&
    checkFeature("captionWordHighlight", access, usage).allowed;

  useEffect(() => {
    if (playable && !restoring) player.play();
  }, [playable, player, restoring]);

  // Reports a restore's (merge of the kept audio) result; always clears the busy state, which
  // disables Captions, Export and Delete.
  const settleRestore = async (result: RestoreAudioResult) => {
    let r = result;
    if ("error" in r) {
      // Restored already (finished in the background after this screen loaded the take): the row
      // no longer lacks sound, so this is not a failure.
      try {
        const now = await (await getRepositories()).recordings.get(id);
        if (now && !now.audioMissing) r = { fileName: now.fileName };
      } catch (e) {
        logDiagnostic("mux", "restore_audio_recheck_failed", e);
      }
    }
    if (!mounted.current) return;
    setRestoring(false);
    if ("error" in r) {
      notify(t("preview.restoreSoundFailed"));
      return;
    }
    setRestored(true);
    announce(t("preview.restoredSound"), "all");
    reload();
  };
  const restoreThrew = (e: unknown): RestoreAudioResult => {
    logDiagnostic("mux", "restore_audio_threw", e);
    return { error: "failed" };
  };

  // Reopened mid-merge (see `restoring`): await the running merge's real result.
  useEffect(() => {
    pendingRestore(id)?.catch(restoreThrew).then(settleRestore);
    // Once per take opened; the callbacks only read stable values (id, reload, setters, refs).
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A saved take on screen is the activation milestone; the hint then points at captions, then Export.
  const firstRunHydrated = useFirstRun((s) => s.hydrated);
  const firstRunFlags = useFirstRun((s) => s.flags);
  const hasRec = !!rec;
  useEffect(() => {
    if (hasRec && firstRunHydrated)
      useFirstRun.getState().complete("firstTakeRecorded");
  }, [hasRec, firstRunHydrated]);
  const tip =
    firstRunHydrated && rec && playable
      ? takeTip(firstRunFlags, hasCaptionText(rec.cues), {
          captions: captionsOk,
          burnIn: burnInOk,
        })
      : null;

  // A take saved with a problem. An unreadable video: the unplayable message says enough, and
  // merging its sound back can only fail.
  const noAudioText =
    rec && ((audioIssue && !restored) || rec.audioMissing) && !unplayable
      ? t("record.savedNoAudio")
      : null;
  const noticeText = !rec
    ? null
    : notice === "storage_full"
      ? t("record.savedStorageFull")
      : notice === "audio_partial"
        ? t("record.savedAudioPartial")
        : notice === "interrupted"
          ? t("record.savedInterrupted")
          : null;
  // VoiceOver ignores the live regions below, so the warnings are announced (useAnnounce header).
  const warning = [noAudioText, noticeText].filter(Boolean).join(" ") || null;
  useAnnounce(warning);
  // The first-take tip announces itself; once a warning was shown it stays quiet, so it neither
  // replaces the warning nor talks over "Sound restored" when the warning goes away.
  const [warned, setWarned] = useState(false);
  if (warning && !warned) setWarned(true);

  if (!rec) {
    // Loading (nothing yet), or a stale link / failed load: say so instead of a blank screen.
    if (data === undefined && !error)
      return (
        <Screen>
          <DelayedLoading />
        </Screen>
      );
    return (
      <Screen>
        <Text center accessibilityLiveRegion="polite">
          {t("preview.notFound")}
        </Text>
        <Button
          testID="take-not-found-back"
          label={t("common.back")}
          variant="secondary"
          onPress={() => router.back()}
        />
      </Screen>
    );
  }

  // Captions saved empty (every cue deleted, or every text cleared) are no captions, like none saved at all.
  const hasCaptions = hasCaptionText(rec.cues);
  const activeCue = rec.cues && hasCaptions
    ? cueAt(rec.cues, time.currentTime * 1000)
    : undefined;

  // The kept audio of a take saved without sound, merged on request (not automatically at launch).
  const restoreSound = async () => {
    if (restoring) return;
    setRestoring(true);
    player.pause();
    let r: RestoreAudioResult;
    try {
      r = await restoreTakeAudio(rec);
    } catch (e) {
      r = restoreThrew(e);
    }
    await settleRestore(r);
  };

  const remove = () =>
    Alert.alert(t("preview.delete"), t("preview.deleteConfirm"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("common.delete"),
        style: "destructive",
        onPress: async () => {
          player.pause();
          try {
            deleteRecordingFile(rec.fileName);
            await (await getRepositories()).recordings.remove(rec.id);
            // Home and Takes, still mounted underneath, stop counting the take.
            useSession.getState().takesChanged();
          } catch (e) {
            logDiagnostic("storage", "take_delete_failed", e);
            notify(t("errors.generic"));
            return;
          }
          // The take is gone, and its unsaved note with it: leaving is not held for the note.
          deleted.current = true;
          noteGuard.current?.discard();
          router.back();
        },
      },
    ]);

  return (
    // keyboard: the take note sits below the tall video, so it must move up out of the keyboard's way.
    <Screen
      keyboard
      footer={
        <View style={styles.footer}>
          {captionsOk ? (
            <Button
              testID="take-captions"
              label={
                hasCaptions ? t("preview.editCaptions") : t("preview.addCaptions")
              }
              icon="text"
              variant="secondary"
              onPress={once(
                () => (player.pause(), router.push(`/captions/${rec.id}`)),
                'open_captions',
              )}
              style={styles.flex}
              disabled={!playable || restoring}
            />
          ) : null}
          <Button
            testID="take-export"
            label={t("preview.export")}
            icon="share-outline"
            onPress={once(
              () => (player.pause(), router.push(`/export/${rec.id}`)),
              'open_export',
            )}
            style={styles.flex}
            disabled={!playable || restoring}
          />
        </View>
      }
    >
      <View
        testID="take-video"
        style={styles.video}
        onLayout={(e) => setFrameWidth(e.nativeEvent.layout.width)}
      >
        {unplayable ? (
          <Text
            testID="take-unplayable"
            center
            color="#fff"
            accessibilityLiveRegion="polite"
            style={styles.message}
          >
            {t("preview.unplayable")}
          </Text>
        ) : exists ? (
          <>
            <VideoView
              player={player}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              nativeControls
            />
            {hasCaptions && rec.captionStyle ? (
              <CaptionPreview
                text={activeCue?.text ?? null}
                // A style reaches the video only through burn-in; without it the preview stays neutral.
                styleId={burnInOk ? rec.captionStyle : "clean"}
                position={rec.captionPosition}
                frameWidth={frameWidth}
                activeWord={
                  highlightOn && activeCue
                    ? activeWordIndex(activeCue, time.currentTime * 1000)
                    : -1
                }
              />
            ) : null}
          </>
        ) : (
          <Text center color="#fff">
            {t("preview.missingFile")}
          </Text>
        )}
      </View>
      {playable && hasCaptions && rec.captionStyle && !burnInOk ? (
        <Text
          testID="take-captions-preview-only"
          variant="caption"
          muted
          center
        >
          {t("preview.captionsPreviewOnly")}
        </Text>
      ) : null}
      {noAudioText ? (
        <Text variant="callout" muted center accessibilityLiveRegion="polite">
          {noAudioText}
        </Text>
      ) : null}
      {restorable && !unplayable ? (
        <Button
          testID="take-restore-sound"
          label={
            restoring ? t("preview.restoringSound") : t("preview.restoreSound")
          }
          icon="volume-high-outline"
          variant="secondary"
          loading={restoring}
          disabled={restoring}
          onPress={() => void restoreSound()}
        />
      ) : null}
      {rec.status === "recovered" && !unplayable ? (
        // The end of the file may be missing. Startup recovery after the app closed mid-take registers
        // the take without a script; a take salvaged in the session (recorder error, or the recorder
        // never confirmed Stop) keeps its script. Shown also next to a notice: neither says it.
        <Text testID="take-recovered-note" variant="callout" muted center>
          {t(rec.scriptId == null ? "preview.recoveredNote" : "preview.salvagedNote")}
        </Text>
      ) : null}
      {noticeText ? (
        <Text variant="callout" muted center accessibilityLiveRegion="polite">
          {noticeText}
        </Text>
      ) : null}
      {tip ? (
        <InlineTip
          testID="take-tip"
          announce={!warning && !warned}
          icon={tip === "export" ? "share-outline" : "text-outline"}
          message={t(
            tip === "captions"
              ? "firstRun.takeTipCaptions"
              : tip === "captionsSrt"
                ? "firstRun.takeTipCaptionsSrt"
                : "firstRun.takeTipExport",
          )}
          onDismiss={() =>
            useFirstRun
              .getState()
              .dismiss("takeTipDismissed", "take_tip_dismissed")
          }
        />
      ) : null}
      <Text muted center>
        {/* An unplayable take has no meaningful length (often 0:00): only its date is shown. */}
        {unplayable
          ? formatDateTime(rec.createdAt)
          : `${t("preview.duration", { d: formatClock(rec.durationMs) })} · ${formatDateTime(rec.createdAt)}`}
      </Text>
      <TakeReview
        key={rec.id}
        id={rec.id}
        isBest={rec.isBest}
        note={rec.note}
        onChanged={reload}
        onNoteFailedChange={setNoteFailed}
        noteGuard={noteGuard}
      />
      <View style={styles.row}>
        {rec.scriptId && data?.hasScript ? (
          <Button
            testID="take-retake"
            label={t("preview.retake")}
            icon="refresh"
            variant="ghost"
            onPress={once(() => router.dismissTo(`/prepare/${rec.scriptId}`), 'retake')}
          />
        ) : null}
        <Button
          testID="take-delete"
          label={t("preview.delete")}
          icon="trash-outline"
          variant="danger"
          onPress={remove}
          disabled={restoring}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  message: { padding: spacing.lg },
  video: {
    aspectRatio: 9 / 16,
    maxHeight: 520,
    alignSelf: "center",
    width: "100%",
    backgroundColor: "#000",
    borderRadius: radius.lg,
    overflow: "hidden",
    justifyContent: "center",
  },
  footer: { flexDirection: "row", gap: spacing.md },
  row: { flexDirection: "row", justifyContent: "center", gap: spacing.md },
});
