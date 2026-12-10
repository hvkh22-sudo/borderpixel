import * as Clipboard from "expo-clipboard";
import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, StyleSheet, TextInput, View } from "react-native";

import { Button } from "../../components/Button";
import { Chip, folderChoiceActions } from "../../components/FolderChips";
import { IconButton } from "../../components/IconButton";
import { NameForm } from "../../components/NameForm";
import { Screen } from "../../components/Screen";
import { Sheet, SheetActions } from "../../components/Sheet";
import { Text } from "../../components/Text";
import {
  createHistory,
  currentText,
  pushVersion,
  redo,
  undo,
  type VersionHistory,
} from "../../features/ai-script-studio/studio";
import { FitMeter } from "../../features/scripts/FitMeter";
import { unfilledBlanks } from "../../features/scripts/templates";
import { insertPause } from "../../features/teleprompter/marks";
import {
  countWords,
  estimateSpeakingSeconds,
} from "../../features/voice-follow/text";
import { useSingleFlight } from "../../hooks/useSingleFlight";
import {
  allTranslations,
  formatDuration,
  t,
} from "../../localization/i18n";
import {
  contentDirectionStyle,
  flipInRtl,
} from "../../localization/layoutDirection";
import { aiAvailable } from "../../services/ai";
import { getRepositories } from "../../services/db";
import { deriveTitle, type Folder } from "../../storage/repositories";
import { useDurationWpm } from "../../state/speakingRate";
import { useTheme } from "../../theme/ThemeProvider";
import { MAX_FONT_SCALE, spacing, typography } from "../../theme/tokens";

const AUTOSAVE_MS = 600;
const UNDO_SNAPSHOT_MS = 1200;

export default function Editor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  // Personal pace when learned, else the default (not the Timed scroll speed).
  const wpm = useDurationWpm();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const aiOn = aiAvailable();
  const [hasVersions, setHasVersions] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [history, setHistory] = useState<VersionHistory>(() =>
    createHistory("", Date.now()),
  );
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ title: "", body: "", dirty: false });
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderSheet, setFolderSheet] = useState<"pick" | "new" | null>(null);

  // Untitled (or auto-titled) scripts keep taking their title from the first line until the user edits the title.
  const autoTitle = useRef(false);
  const loadedOnce = useRef(false);
  /** Last cursor/selection in the body, for inserting a pause mark there. */
  const selection = useRef<{ start: number; end: number } | null>(null);

  // Load on first focus, and reload when returning from a modal (AI Studio applies drafts and restores
  // versions directly in storage). Pending local edits win; they are flushed before Studio opens.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const repos = await getRepositories();
        const s = await repos.scripts.get(id);
        // Without the AI service the Studio button only opens version history: shown when there is some.
        if (!aiOn) {
          const versions = await repos.scripts.listVersions(id).catch(() => []);
          if (alive) setHasVersions(versions.length > 0);
        }
        if (!alive) return;
        if (loadedOnce.current) {
          if (!s || latest.current.dirty) return;
          if (
            s.body === latest.current.body &&
            s.title === latest.current.title
          )
            return;
          // Studio writes only the body; an auto title follows its new first line.
          const nextTitle = autoTitle.current
            ? deriveTitle(s.body, t("common.untitled"))
            : s.title;
          const saved =
            nextTitle === s.title ||
            (await repos.scripts.update(id, { title: nextTitle }).then(
              () => true,
              () => false,
            ));
          if (!alive || latest.current.dirty) return;
          if (snapTimer.current) clearTimeout(snapTimer.current);
          // A failed title write stays dirty, so the next flush retries it.
          latest.current = { title: nextTitle, body: s.body, dirty: !saved };
          selection.current = null;
          setTitle(nextTitle);
          setBody(s.body);
          // The stored text becomes the newest history version, so undo returns to the pre-AI text.
          setHistory((h) => pushVersion(h, s.body, "manual", Date.now()));
          return;
        }
        if (!s) {
          setMissing(true);
          return;
        }
        await repos.scripts.markOpened(id);
        const allFolders = await repos.folders.list();
        if (!alive) return;
        loadedOnce.current = true;
        const untitled = t("common.untitled");
        // A blank script keeps the untitled text of the language it was created in.
        autoTitle.current =
          s.title === "" ||
          allTranslations("common.untitled").includes(s.title) ||
          s.title === deriveTitle(s.body, untitled);
        setFolders(allFolders);
        setFolderId(s.folderId);
        setTitle(s.title);
        setBody(s.body);
        latest.current = { title: s.title, body: s.body, dirty: false };
        setHistory(createHistory(s.body, Date.now()));
        setLoaded(true);
      })();
      return () => {
        alive = false;
      };
    }, [id, aiOn]),
  );

  const flush = useCallback(async () => {
    if (!latest.current.dirty) return;
    const pending = latest.current;
    pending.dirty = false;
    setSaveState("saving");
    try {
      const repos = await getRepositories();
      await repos.scripts.update(id, {
        title: pending.title,
        body: pending.body,
      });
      if (!latest.current.dirty) setSaveState("saved");
    } catch (e) {
      // Not saved: stay dirty so the next change, background or leaving the screen retries.
      if (latest.current === pending) pending.dirty = true;
      if (__DEV__) console.warn("script save failed", e);
    }
  }, [id]);

  // Leaving the screen (it may stay mounted under the next one): save now, so the library shows
  // the new title and preview instead of waiting for the debounce or the unmount.
  useFocusEffect(
    useCallback(
      () => () => {
        void flush();
      },
      [flush],
    ),
  );

  // Save immediately when the app backgrounds or the screen unmounts.
  useEffect(() => {
    const sub = AppState.addEventListener(
      "change",
      (s) => s !== "active" && void flush(),
    );
    return () => {
      sub.remove();
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (snapTimer.current) clearTimeout(snapTimer.current);
      void flush();
    };
  }, [flush]);

  const schedule = (nextTitle: string, nextBody: string) => {
    // Nothing is written before the stored script has loaded: an early edit would overwrite it
    // (with an empty title and the edit alone) while the screen still shows the old text.
    if (!loadedOnce.current) return;
    latest.current = { title: nextTitle, body: nextBody, dirty: true };
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
  };

  const onBody = (text: string) => {
    setBody(text);
    const nextTitle = autoTitle.current
      ? deriveTitle(text, t("common.untitled"))
      : title;
    if (nextTitle !== title) setTitle(nextTitle);
    schedule(nextTitle, text);
    if (snapTimer.current) clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(
      () => setHistory((h) => pushVersion(h, text, "manual", Date.now())),
      UNDO_SNAPSHOT_MS,
    );
  };

  const applyHistory = (h: VersionHistory) => {
    if (snapTimer.current) clearTimeout(snapTimer.current);
    setHistory(h);
    const text = currentText(h);
    selection.current = null;
    setBody(text);
    const nextTitle = autoTitle.current
      ? deriveTitle(text, t("common.untitled"))
      : title;
    if (nextTitle !== title) setTitle(nextTitle);
    schedule(nextTitle, text);
  };

  const pasteAppend = async () => {
    const clip = await Clipboard.getStringAsync();
    if (!clip) return;
    const next = body ? `${body}\n\n${clip}` : clip;
    selection.current = null;
    setHistory((h) =>
      pushVersion(
        pushVersion(h, body, "manual", Date.now()),
        next,
        "manual",
        Date.now(),
      ),
    );
    onBody(next);
  };

  const insertPauseMark = () => {
    const { start, end } = selection.current ?? {
      start: body.length,
      end: body.length,
    };
    const next = insertPause(body, start, end);
    setHistory((h) =>
      pushVersion(
        pushVersion(h, body, "manual", Date.now()),
        next.text,
        "manual",
        Date.now(),
      ),
    );
    selection.current = { start: next.cursor, end: next.cursor };
    onBody(next.text);
  };

  const openFolderPicker = async () => {
    setFolders(await (await getRepositories()).folders.list());
    setFolderSheet("pick");
  };

  const moveTo = async (next: string | null) => {
    setFolderSheet(null);
    await (await getRepositories()).scripts.moveToFolder(id, next);
    setFolderId(next);
  };

  const createFolderAndMove = async (name: string) => {
    const repos = await getRepositories();
    const f = await repos.folders.create(name);
    setFolders(await repos.folders.list());
    await moveTo(f.id);
  };

  const once = useSingleFlight();
  const startRecording = async () => {
    if (!body.trim()) {
      Alert.alert(t("editor.emptyRecord"));
      return;
    }
    await flush();
    router.push(`/prepare/${id}`);
  };

  if (missing) {
    return (
      <Screen>
        <Text center accessibilityLiveRegion="polite">
          {t("errors.notFound")}
        </Text>
        <Button
          testID="editor-not-found-back"
          label={t("common.back")}
          variant="secondary"
          onPress={() => router.back()}
        />
      </Screen>
    );
  }

  const words = countWords(body);
  const blanks = unfilledBlanks(body).length;
  const spokenSec = estimateSpeakingSeconds(body, wpm);
  const folderLabel =
    folders.find((f) => f.id === folderId)?.name ?? t("folders.noFolder");
  // Make sure an in-progress edit is part of history before undoing.
  const pendingSnapshot = () =>
    currentText(history) !== body
      ? pushVersion(history, body, "manual", Date.now())
      : history;

  return (
    <Screen
      scroll={false}
      keyboard
      contentStyle={styles.content}
      footer={
        <View style={styles.footerRow}>
          {aiOn || hasVersions ? (
            <Button
              testID="editor-ai"
              label={aiOn ? t("editor.aiImprove") : t("studio.history")}
              icon={aiOn ? "sparkles-outline" : "time-outline"}
              variant="secondary"
              onPress={async () => (
                await flush(),
                router.push(`/studio?scriptId=${id}`)
              )}
            />
          ) : null}
          <Button
            testID="editor-record"
            label={t("editor.record")}
            icon="videocam"
            variant="record"
            onPress={() => once(startRecording)()}
            style={styles.flex}
          />
        </View>
      }
    >
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerActions}>
              <IconButton
                testID="editor-undo"
                icon="arrow-undo"
                iconStyle={flipInRtl()}
                label={t("common.undo")}
                disabled={
                  history.current === 0 && currentText(history) === body
                }
                onPress={() => applyHistory(undo(pendingSnapshot()))}
              />
              <IconButton
                testID="editor-redo"
                icon="arrow-redo"
                iconStyle={flipInRtl()}
                label={t("common.redo")}
                // An edit not yet snapshotted ends the redo branch; redoing would drop it.
                disabled={
                  history.current >= history.versions.length - 1 ||
                  currentText(history) !== body
                }
                onPress={() => applyHistory(redo(pendingSnapshot()))}
              />
              <IconButton
                testID="editor-pause"
                icon="pause-outline"
                label={t("editor.insertPause")}
                disabled={!loaded}
                onPress={insertPauseMark}
              />
              <IconButton
                testID="editor-paste"
                icon="clipboard-outline"
                label={t("editor.pasteAppend")}
                disabled={!loaded}
                onPress={pasteAppend}
              />
            </View>
          ),
        }}
      />
      <TextInput
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        testID="editor-title"
        value={title}
        onChangeText={(raw) => {
          // Titles are one line of text but may wrap; a pasted newline becomes a space.
          const v = raw.replace(/\s*\n\s*/g, " ");
          autoTitle.current = false;
          setTitle(v);
          schedule(v, body);
        }}
        placeholder={t("editor.titlePlaceholder")}
        placeholderTextColor={colors.textMuted}
        style={[
          typography.title,
          { color: colors.text },
          contentDirectionStyle(title),
        ]}
        accessibilityLabel={t("editor.titlePlaceholder")}
        editable={loaded}
        // Wrap long titles instead of scrolling them sideways; Return still ends editing.
        multiline
        scrollEnabled={false}
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
      />
      {loaded ? (
        <View style={styles.chipRow}>
          <Chip
            testID="editor-folder-chip"
            icon="folder-outline"
            label={folderLabel}
            accessibilityLabel={t("folders.editorChip", { name: folderLabel })}
            accessibilityHint={t("folders.editorChipHint")}
            onPress={() => void openFolderPicker()}
          />
        </View>
      ) : null}
      {/* Not a live region: it changes on every keystroke and would interrupt dictation/typing feedback. */}
      <Text testID="editor-stats" variant="caption" muted>
        {t("editor.stats", { words, duration: formatDuration(spokenSec) })}
        {blanks > 0
          ? ` · ${blanks === 1 ? t("editor.blanksOne") : t("editor.blanksMany", { n: blanks })}`
          : ""}{" "}
        · {saveState === "saved" ? t("editor.saved") : t("editor.saving")}
      </Text>
      {words > 0 ? <FitMeter seconds={spokenSec} /> : null}
      <TextInput
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        testID="editor-body"
        value={body}
        onChangeText={onBody}
        onSelectionChange={(e) => (selection.current = e.nativeEvent.selection)}
        multiline
        autoFocus={loaded && body.length === 0}
        placeholder={t("editor.bodyPlaceholder")}
        placeholderTextColor={colors.textMuted}
        style={[
          typography.body,
          styles.body,
          { color: colors.text },
          contentDirectionStyle(body),
        ]}
        textAlignVertical="top"
        accessibilityLabel={t("editor.bodyPlaceholder")}
        editable={loaded}
        scrollEnabled
      />
      <Sheet
        visible={folderSheet !== null}
        onClose={() => setFolderSheet(null)}
        title={
          folderSheet === "new"
            ? t("folders.newFolder")
            : t("folders.moveTitle", { title: title || t("common.untitled") })
        }
      >
        {folderSheet === "new" ? (
          <NameForm
            placeholder={t("folders.namePlaceholder")}
            submitLabel={t("folders.create")}
            cancelLabel={t("common.cancel")}
            onCancel={() => setFolderSheet(null)}
            onSubmit={(name) => void createFolderAndMove(name)}
          />
        ) : (
          <SheetActions
            onCancel={() => setFolderSheet(null)}
            actions={folderChoiceActions(
              folders,
              folderId,
              (next) => void moveTo(next),
              () => setFolderSheet("new"),
            )}
          />
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: spacing.sm },
  body: { flex: 1, fontSize: 18, lineHeight: 27 },
  footerRow: { flexDirection: "row", gap: spacing.md },
  headerActions: { flexDirection: "row" },
  chipRow: { flexDirection: "row" },
});
