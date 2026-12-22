import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { usePreventRemove } from "expo-router/react-navigation";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  AppState,
  Linking,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from "react-native";

import { Button } from "../../components/Button";
import { Chip, folderChoiceActions } from "../../components/FolderChips";
import { IconButton } from "../../components/IconButton";
import { LoadError } from "../../components/LoadError";
import { NameForm } from "../../components/NameForm";
import { notify } from "../../components/notify";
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
import { isAutoTitle } from "../../features/scripts/content";
import { shouldUseCompactEditor } from "../../features/scripts/editorLayout";
import { FitMeter } from "../../features/scripts/FitMeter";
import { unfilledBlanks } from "../../features/scripts/templates";
import { countPauses, insertPause } from "../../features/teleprompter/marks";
import {
  countWords,
  speakingSecondsFromWords,
} from "../../features/voice-follow/text";
import { announce, useAnnounce } from "../../hooks/useAnnounce";
import { useKeyboard } from "../../hooks/useKeyboardVisible";
import { useSingleFlight } from "../../hooks/useSingleFlight";
import { formatDuration, t } from "../../localization/i18n";
import {
  bidiIsolate,
  contentDirectionStyle,
  flipInRtl,
} from "../../localization/layoutDirection";
import { aiAvailable } from "../../services/ai";
import { readClipboardText } from "../../services/clipboard";
import { getRepositories } from "../../services/db";
import { logDiagnostic } from "../../services/diagnosticsLog";
import { deriveTitle, FolderNameTakenError, type Folder } from "../../storage/repositories";
import { useFirstRun } from "../../state/firstRun";
import { leaveGuardsOff, useSession } from "../../state/session";
import { useDurationWpm } from "../../state/speakingRate";
import { useTheme } from "../../theme/ThemeProvider";
import { MAX_FONT_SCALE, spacing, typography } from "../../theme/tokens";

const AUTOSAVE_MS = 600;
const UNDO_SNAPSHOT_MS = 1200;
/** After a failed save, the next attempt (unless an edit, backgrounding or leaving saves first). */
const SAVE_RETRY_MS = 5000;

export default function Editor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  // Personal pace when learned, else the default (not the Timed scroll speed).
  const wpm = useDurationWpm();
  const { fontScale, height: windowHeight } = useWindowDimensions();
  const keyboard = useKeyboard();
  // Large text or a short screen (e.g. 360x640, landscape) with the keyboard up: see editorLayout.ts.
  const compact = shouldUseCompactEditor({
    keyboardUp: keyboard.visible,
    fontScale,
    windowHeight,
    keyboardHeight: keyboard.height,
  });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  /** The first load failed (e.g. a storage error): shown with Retry instead of a disabled empty editor. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const aiOn = aiAvailable();
  const [hasVersions, setHasVersions] = useState(false);
  // "failed": the last save did not reach storage; it stays until a save succeeds, so a user
  // never leaves thinking the script was saved.
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed">(
    "saved",
  );
  const saveFailing = useRef(false);
  // The stats line is not a live region (it changes on every keystroke), so a failed save is
  // announced once per run of failures, and the save that ends it, on every platform.
  useAnnounce(saveState === "failed" ? t("editor.notSaved") : null, "all");
  const announcedFailure = useRef(false);
  useEffect(() => {
    if (saveState === "failed") announcedFailure.current = true;
    else if (saveState === "saved" && announcedFailure.current) {
      announcedFailure.current = false;
      announce(t("editor.saved"), "all");
    }
  }, [saveState]);
  /** The latest flush, for the retry timer that a failed flush sets. */
  const flushRef = useRef<() => Promise<boolean>>(async () => true);
  /** The save that is writing now, if any: leaving waits for it before saving again. */
  const inFlight = useRef<Promise<boolean> | null>(null);
  const mounted = useRef(true);
  const [history, setHistory] = useState<VersionHistory>(() =>
    createHistory("", Date.now()),
  );
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ title: "", body: "", dirty: false });
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderSheet, setFolderSheet] = useState<"pick" | "new" | null>(null);
  /** Paste found nothing, or iOS would not let the app read it: said until the next edit. */
  const [pasteNote, setPasteNote] = useState<"empty" | "denied" | null>(null);
  /** B100: the script had no text when opened (Create › Blank, Library +); see `discardIfUntouchedEmpty`. */
  const emptyAtLoad = useRef(false);
  const discarded = useRef(false);
  /** The folder when opened: a blank script the user files into a folder is kept (B100). */
  const folderAtLoad = useRef<string | null>(null);
  /** Set when this screen opens Studio or Prepare on top of itself: that blur is not "leaving" (B100). */
  const leavingForward = useRef(false);

  // Untitled (or auto-titled) scripts keep taking their title from the first line until the user edits the title.
  const autoTitle = useRef(false);
  const loadedOnce = useRef(false);
  const bodyInput = useRef<TextInputInstance>(null);
  /** The pending first-load focus of the body (a new blank script opens with the keyboard up). */
  const focusFrame = useRef<number | null>(null);
  /** Last cursor/selection in the body, for inserting a pause mark there. */
  const selection = useRef<{ start: number; end: number } | null>(null);
  /**
   * Caret to send to the native body after Pause or Paste replaced its value from JS. That change
   * sends no selection event back, and the platforms keep the old caret (iOS at the same distance
   * from the end, Android scaled), so the next keystroke could land inside the mark or the paste.
   */
  const pendingCursor = useRef<number | null>(null);
  /** B113: how many takes this script has (the "Takes" chip opens them). */
  const [takeCount, setTakeCount] = useState(0);

  useEffect(() => {
    if (loadedOnce.current && folderId !== folderAtLoad.current) emptyAtLoad.current = false;
  }, [folderId]);

  // Counted on every focus: a take recorded from Prepare is counted on the way back.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void getRepositories()
        .then((repos) => repos.recordings.countForScript(id))
        .then((n) => alive && setTakeCount(n))
        .catch((e: unknown) => logDiagnostic("storage", "editor_takes_count_failed", e));
      return () => {
        alive = false;
      };
    }, [id]),
  );

  // Load on first focus, and reload when returning from a modal (AI Studio applies drafts and restores
  // versions directly in storage). Pending local edits win; they are flushed before Studio opens.
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      leavingForward.current = false;
      void (async () => {
        try {
          const repos = await getRepositories();
          let s = await repos.scripts.get(id);
          // Without the AI service the Studio button only opens version history: shown when there is some.
          if (!aiOn) {
            const versions = await repos.scripts
              .listVersions(id)
              .catch(() => []);
            if (alive) setHasVersions(versions.length > 0);
          }
          if (!alive) return;
          if (loadedOnce.current) {
            // Back on a script discarded when the screen was left (B100): it is kept after all.
            // Falls through to the reload below, so text written meanwhile (e.g. by Studio) is shown.
            if (discarded.current) {
              discarded.current = false;
              await repos.scripts.restore(id);
              s = await repos.scripts.get(id);
              if (!alive) return;
            }
            // A take or a Studio version made while the screen was covered (Prepare, Studio, Takes)
            // makes it a kept script, even if its text is cleared afterwards (bug hunt 2026-12-21).
            if (emptyAtLoad.current) {
              const [takes, versions] = await Promise.all([
                repos.recordings.countForScript(id).catch(() => 1),
                repos.scripts.listVersions(id).then((v) => v.length, () => 1),
              ]);
              if (takes > 0 || versions > 0) emptyAtLoad.current = false;
              if (!alive) return;
            }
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
            const storedBody = s.body;
            setHistory((h) => pushVersion(h, storedBody, "manual", Date.now()));
            return;
          }
          if (!s) {
            setMissing(true);
            return;
          }
          await repos.scripts.markOpened(id);
          const allFolders = await repos.folders.list();
          // A script with stored versions (Studio history) is never discarded: those versions are user text.
          const storedVersions = s.body.trim() === ""
            ? await repos.scripts.listVersions(id).then((v) => v.length, () => 1)
            : 0;
          if (!alive) return;
          loadedOnce.current = true;
          // A blank script keeps the untitled text of the language it was created in.
          autoTitle.current = isAutoTitle(s.title, s.body);
          // Only a script that was just made: never saved since it was created (title and body
          // writes move updated_at), not starred (a star the Library + button set in Favorites does
          // not count: it is not the user's), and with no takes. An older script the user
          // emptied earlier is kept. A reopen alone does not count: a process kill skips the
          // discard on leaving, and this load's markOpened already ran then, so requiring a first
          // visit left an empty "Untitled" row behind forever. Filing into a folder does not move
          // updated_at, so a reopened script must also have no folder (a first visit may: Library +
          // inside a folder).
          const takesNow = s.body.trim() === ""
            ? await repos.recordings.countForScript(id).catch(() => 1)
            : 0;
          if (!alive) return;
          const starredAtCreation = useSession.getState().takeStarredAtCreation(id);
          emptyAtLoad.current =
            s.body.trim() === "" &&
            storedVersions === 0 &&
            takesNow === 0 &&
            (!s.favorite || starredAtCreation) &&
            s.updatedAt === s.createdAt &&
            (s.lastOpenedAt === s.createdAt || s.folderId === null);
          folderAtLoad.current = s.folderId;
          setFolders(allFolders);
          setFolderId(s.folderId);
          setTitle(s.title);
          setBody(s.body);
          latest.current = { title: s.title, body: s.body, dirty: false };
          setHistory(createHistory(s.body, Date.now()));
          setLoaded(true);
          // `autoFocus` is read only when the input mounts, which is before this load, so a blank
          // script focuses its body here, once, after the now-editable input has rendered.
          if (s.body === "") {
            focusFrame.current = requestAnimationFrame(() => {
              focusFrame.current = null;
              if (mounted.current) bodyInput.current?.focus();
            });
          }
        } catch (e) {
          logDiagnostic("storage", "editor_load_failed", e);
          // A failed refresh keeps the loaded text (and any pending edits) on screen.
          if (alive && !loadedOnce.current) setLoadFailed(true);
        }
      })();
      return () => {
        alive = false;
      };
      // `loadAttempt` re-runs the load when Retry is pressed.
    }, [id, aiOn, loadAttempt]), // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Saves the pending edit, if any. True when nothing is left to save, false when the write failed. */
  const flush = useCallback((): Promise<boolean> => {
    if (!latest.current.dirty) return Promise.resolve(true);
    const run = write();
    inFlight.current = run;
    void run.then(() => {
      if (inFlight.current === run) inFlight.current = null;
    });
    return run;
    async function write(): Promise<boolean> {
      const pending = latest.current;
      pending.dirty = false;
      setSaveState((st) => (st === "failed" ? st : "saving"));
      try {
        const repos = await getRepositories();
        await repos.scripts.update(id, {
          title: pending.title,
          body: pending.body,
        });
        saveFailing.current = false;
        // A blank script becomes a kept one with text or a typed title (B100): the first-run step.
        if (pending.body.trim() !== "" || !autoTitle.current)
          useFirstRun.getState().complete("firstScriptCreated");
        // A list loaded on focus (Home, Library) shows the new title and preview even when it loaded
        // while this save was still running (the save on leaving the screen).
        useSession.getState().scriptsChanged();
        setSaveState(latest.current.dirty ? "saving" : "saved");
        return true;
      } catch (e) {
        // Not saved: stay dirty so a retry, the next change, background or leaving the screen saves it.
        if (latest.current === pending) pending.dirty = true;
        // Logged once per run of failures, not on every retry.
        if (!saveFailing.current)
          logDiagnostic("storage", "script_save_failed", e);
        saveFailing.current = true;
        setSaveState("failed");
        if (mounted.current && !saveTimer.current) {
          saveTimer.current = setTimeout(() => {
            saveTimer.current = null;
            void flushRef.current();
          }, SAVE_RETRY_MS);
        }
        return false;
      }
    }
  }, [id]);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  /**
   * B100: a script that was empty when opened and is still empty with an automatic title (Create ›
   * Blank or Library +, then Back) is soft-deleted instead of leaving an empty "Untitled" row. Never
   * a script with any text or a typed title, nor an existing script the user emptied (on this visit
   * or an earlier one), nor one the user starred, has takes or Studio versions (checked again on each
   * return to this screen), was filed into a folder, or had Prepare, Studio or Takes opened from this
   * screen. Restorable
   * (`scripts.restore`), and restored if the user comes back to this screen. True when discarded.
   */
  const discardIfUntouchedEmpty = useCallback((): boolean => {
    const { body: b } = latest.current;
    if (!loadedOnce.current || !emptyAtLoad.current || discarded.current || !autoTitle.current || b.trim() !== "") return false;
    discarded.current = true;
    latest.current.dirty = false;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    void getRepositories()
      .then((repos) => repos.scripts.remove(id))
      // The list under this screen may have loaded before the removal landed: it reloads now.
      .then(() => useSession.getState().scriptsChanged())
      .catch((e: unknown) => logDiagnostic("storage", "discard_empty_failed", e));
    return true;
  }, [id]);

  // Leaving the screen (it may stay mounted under the next one): save now, so the library shows
  // the new title and preview instead of waiting for the debounce or the unmount. An untouched empty
  // script goes now, before the library reloads (the unmount comes after the transition).
  useFocusEffect(
    useCallback(
      () => () => {
        if (leavingForward.current || !discardIfUntouchedEmpty()) void flush();
      },
      [flush, discardIfUntouchedEmpty],
    ),
  );

  // Save immediately when the app backgrounds or the screen unmounts.
  useEffect(() => {
    mounted.current = true;
    const sub = AppState.addEventListener(
      "change",
      (s) => s !== "active" && void flush(),
    );
    return () => {
      sub.remove();
      mounted.current = false;
      if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
      focusFrame.current = null;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      if (snapTimer.current) clearTimeout(snapTimer.current);
      if (!discardIfUntouchedEmpty()) void flush();
    };
  }, [flush, discardIfUntouchedEmpty]);

  /**
   * While the last save failed (e.g. a full phone), leaving is held: once the screen is gone a failed
   * save is not retried, and a save still running on the way out could fail unseen, so the edit would
   * be lost silently. Try again waits for a running save, saves, and leaves only when it worked;
   * Discard leaves without saving the edit; Cancel stays (the automatic retry keeps going).
   */
  const saveBeforeLeaving = async (): Promise<boolean> => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (inFlight.current) await inFlight.current;
    return flush();
  };
  usePreventRemove(saveState === "failed", ({ repeat }) => {
    const discard = () => {
      // A fresh object, so a save still running that fails now leaves it clean (its catch only
      // re-marks the edit it was writing) and nothing stores the discarded text on unmount.
      latest.current = { ...latest.current, dirty: false };
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      setSaveState("saved");
      repeat();
    };
    // Delete all is returning to Home: the script is gone, there is nothing left to save into.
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
          void saveBeforeLeaving().then((ok) => {
            if (ok && mounted.current) repeat();
          }),
      },
    ]);
  });

  const schedule = (nextTitle: string, nextBody: string) => {
    // Nothing is written before the stored script has loaded: an early edit would overwrite it
    // (with an empty title and the edit alone) while the screen still shows the old text.
    if (!loadedOnce.current) return;
    latest.current = { title: nextTitle, body: nextBody, dirty: true };
    setSaveState((st) => (st === "failed" ? st : "saving"));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      void flush();
    }, AUTOSAVE_MS);
  };

  const onBody = (text: string) => {
    setPasteNote(null);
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

  /**
   * Asks for the caret at `cursor` once `nextText` is in the box. When Pause or Paste leaves the
   * text unchanged, `body` does not change and the layout effect below would not run, so a stored
   * request would wait for the next keystroke and then pull the caret back. Place it now instead.
   */
  const placeCaretAfter = (nextText: string, cursor: number) => {
    if (nextText === body) {
      pendingCursor.current = null;
      bodyInput.current?.setSelection(cursor, cursor);
    } else {
      pendingCursor.current = cursor;
    }
  };

  const pasteAppend = async () => {
    const read = await readClipboardText();
    if (read.kind !== "text") {
      setPasteNote(read.kind);
      announce(t(read.kind === "denied" ? "create.clipboardDenied" : "create.clipboardEmpty"), "all");
      return;
    }
    const clip = read.text;
    const next = body ? `${body}\n\n${clip}` : clip;
    selection.current = { start: next.length, end: next.length };
    placeCaretAfter(next, next.length);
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
    placeCaretAfter(next.text, next.cursor);
    onBody(next.text);
  };

  // Runs after the TextInput's own layout effect has sent the new text, so the caret is placed in
  // it. Only once per Pause/Paste: a controlled `selection` prop would fight IME composition.
  useLayoutEffect(() => {
    const cursor = pendingCursor.current;
    if (cursor === null) return;
    pendingCursor.current = null;
    bodyInput.current?.setSelection(cursor, cursor);
  }, [body]);

  // Both are called fire-and-forget from the chip and the sheet, so a storage error must be caught
  // here: otherwise the tap does nothing and the chip silently keeps the old folder.
  const openFolderPicker = async () => {
    try {
      setFolders(await (await getRepositories()).folders.list());
      setFolderSheet("pick");
    } catch (e) {
      logDiagnostic("storage", "folder_list_failed", e);
      notify(t("errors.generic"));
    }
  };

  /** Files the script and updates the chip once stored; throws on a storage error. */
  const writeFolder = async (next: string | null) => {
    await (await getRepositories()).scripts.moveToFolder(id, next);
    setFolderId(next);
  };

  const moveTo = async (next: string | null) => {
    setFolderSheet(null);
    try {
      await writeFolder(next);
    } catch (e) {
      logDiagnostic("storage", "folder_move_failed", e);
      notify(t("errors.generic"));
    }
  };

  const createFolderAndMove = async (name: string) => {
    // Close the form before the first await (as the Library does), so a second tap on Create or
    // keyboard Done cannot create the folder again while this one is still being stored.
    setFolderSheet(null);
    try {
      const repos = await getRepositories();
      const f = await repos.folders.create(name);
      setFolders(await repos.folders.list());
      // writeFolder, not moveTo: a failed move lands in the catch below, so it is told only once.
      await writeFolder(f.id);
    } catch (e) {
      // The form already refuses taken names; this covers a list that changed meanwhile and storage errors.
      setFolderSheet(null);
      if (e instanceof FolderNameTakenError) {
        notify(t("folders.nameTaken"));
        return;
      }
      logDiagnostic("storage", "folder_create_failed", e);
      notify(t("errors.generic"));
    }
  };

  const once = useSingleFlight();
  /**
   * Opens Prepare, Studio or Takes on top of this screen. From then on the script is never discarded
   * as untouched (B100): a take or a Studio version may come of it, and clearing the text on the way
   * back must not take those with it (bug hunt 2026-12-21).
   */
  const goForward = async (path: string) => {
    await flush();
    emptyAtLoad.current = false;
    leavingForward.current = true;
    router.push(path);
  };
  const startRecording = async () => {
    // No words (empty, or only emoji, symbols or `//` pauses): Prepare would only send the user back.
    if (countWords(body) === 0) {
      notify(t("editor.emptyRecord"));
      return;
    }
    await goForward(`/prepare/${id}`);
  };
  // Studio and Takes go through the same guard as Record: a double tap would push the screen twice,
  // and a Studio opened on the older text could later overwrite the newer draft.
  const openStudio = () => goForward(`/studio?scriptId=${id}`);
  const openTakes = () => goForward(`/takes?scriptId=${id}`);

  // Counted once per text, not on every render (each re-render of a long script re-read all of it).
  // The stats read a deferred copy of the body, so on a long script a keystroke updates the text box
  // first and the counts catch up in a render React can interrupt. The duration reuses the word count
  // (estimateSpeakingSeconds would count the words a second time).
  const statsBody = useDeferredValue(body);
  const words = useMemo(() => countWords(statsBody), [statsBody]);
  const pauses = useMemo(() => countPauses(statsBody), [statsBody]);
  const blanks = useMemo(() => unfilledBlanks(statsBody).length, [statsBody]);
  const spokenSec = useMemo(
    () => speakingSecondsFromWords(words, pauses, wpm),
    [words, pauses, wpm],
  );

  if (loadFailed) {
    return (
      <Screen>
        <LoadError
          testID="editor-load-retry"
          onRetry={() => {
            setLoadFailed(false);
            setLoadAttempt((n) => n + 1);
          }}
        />
      </Screen>
    );
  }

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
        compact ? undefined : (
        <View style={styles.footerRow}>
          {aiOn || hasVersions ? (
            <Button
              testID="editor-ai"
              label={aiOn ? t("editor.aiImprove") : t("studio.history")}
              icon={aiOn ? "sparkles-outline" : "time-outline"}
              variant="secondary"
              onPress={() => once(openStudio, 'open_studio')()}
            />
          ) : null}
          <Button
            testID="editor-record"
            label={t("editor.record")}
            icon="videocam"
            variant="record"
            onPress={() => once(startRecording, 'start_recording')()}
            style={styles.flex}
          />
        </View>
        )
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
          setTitle(v);
          // A cleared title goes back to the automatic one (stored, never blank); the field keeps
          // what was typed, so its placeholder shows while the user edits.
          autoTitle.current = v.trim() === "";
          schedule(autoTitle.current ? deriveTitle(body, t("common.untitled")) : v, body);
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
      {loaded && !compact ? (
        <View style={styles.chipRow}>
          <Chip
            testID="editor-folder-chip"
            icon="folder-outline"
            label={folderLabel}
            accessibilityLabel={t("folders.editorChip", { name: folderLabel })}
            accessibilityHint={t("folders.editorChipHint")}
            onPress={() => void openFolderPicker()}
          />
          {takeCount > 0 ? (
            <Chip
              testID="editor-takes-chip"
              icon="film-outline"
              label={t("takes.editorChip", { n: takeCount })}
              accessibilityHint={t("takes.editorChipHint")}
              onPress={() => once(openTakes, 'open_takes')()}
            />
          ) : null}
        </View>
      ) : null}
      {/* Not a live region: it changes on every keystroke and would interrupt dictation/typing feedback. */}
      <Text testID="editor-stats" variant="caption" muted>
        {t("editor.stats", { words: t("common.words", { n: words }), duration: formatDuration(spokenSec) })}
        {blanks > 0
          ? ` · ${blanks === 1 ? t("editor.blanksOne") : t("editor.blanksMany", { n: blanks })}`
          : ""}{" "}
        ·{" "}
        {saveState === "saved"
          ? t("editor.saved")
          : saveState === "failed"
            ? t("editor.notSaved")
            : t("editor.saving")}
      </Text>
      {pasteNote ? (
        <Text testID="editor-paste-empty" variant="caption" muted>
          {t(pasteNote === "denied" ? "create.clipboardDenied" : "create.clipboardEmpty")}
        </Text>
      ) : null}
      {pasteNote === "denied" ? (
        <Button
          testID="editor-paste-settings"
          label={t("common.openSettings")}
          variant="secondary"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
      {words > 0 && !compact ? <FitMeter seconds={spokenSec} /> : null}
      <TextInput
        ref={bodyInput}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        testID="editor-body"
        value={body}
        onChangeText={(text) => {
          // Typed text already has the caret where the user put it: never apply a caret request
          // left over from Pause or Paste (those call onBody directly, not this handler).
          pendingCursor.current = null;
          onBody(text);
        }}
        onSelectionChange={(e) => (selection.current = e.nativeEvent.selection)}
        // Leaving the body (e.g. for the title) sends no selection event, so a range selected to copy
        // would stay stored and Pause would replace that now-invisible text. Keep only a caret at its end.
        onBlur={() => {
          const sel = selection.current;
          if (sel && sel.start !== sel.end) {
            const end = Math.max(sel.start, sel.end);
            selection.current = { start: end, end };
          }
        }}
        multiline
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
            : t("folders.moveTitle", {
                title: bidiIsolate(
                  title || deriveTitle(body, t("common.untitled")),
                ),
              })
        }
      >
        {folderSheet === "new" ? (
          <NameForm
            placeholder={t("folders.namePlaceholder")}
            submitLabel={t("folders.create")}
            cancelLabel={t("common.cancel")}
            onCancel={() => setFolderSheet(null)}
            onSubmit={(name) => void createFolderAndMove(name)}
            takenNames={folders.map((f) => f.name)}
            takenMessage={t("folders.nameTaken")}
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
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});
