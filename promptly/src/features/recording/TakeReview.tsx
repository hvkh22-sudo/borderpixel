import { type RefObject, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '../../components/Button';
import { Text } from '../../components/Text';
import { useAnnounce } from '../../hooks/useAnnounce';
import { t } from '../../localization/i18n';
import { contentDirectionStyle } from '../../localization/layoutDirection';
import { getRepositories } from '../../services/db';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { useSession } from '../../state/session';
import { TAKE_NOTE_MAX, normalizeTakeNote } from '../../storage/repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, spacing } from '../../theme/tokens';

interface Props {
  id: string;
  isBest: boolean;
  note: string | null;
  /** Called after the best mark changed, so the screen reloads the take. */
  onChanged(): void;
  /** Called when the note stops or starts being stored, so the screen can hold leaving while it is not. */
  onNoteFailedChange?(failed: boolean): void;
  /** Lets the screen save the note now (Try again) or drop it (Discard) when leaving is held. */
  noteGuard?: RefObject<TakeNoteGuard | null>;
}

export interface TakeNoteGuard {
  /** Waits for a save still running, then saves the note; true when it is stored. */
  saveNow(): Promise<boolean>;
  /** Drops the unsaved note: no more retries, and nothing written when the screen goes away. */
  discard(): void;
}

/**
 * Take screen: mark the best take and keep a short private note. The note saves when editing
 * ends, when the app goes to the background and when the screen goes away, so neither a quick
 * back swipe nor the OS killing a backgrounded app loses it.
 */
/** Same pause as the script editor's autosave. */
const NOTE_AUTOSAVE_MS = 600;
/** After a failed save, the next attempt while the screen is open (as the script editor). */
const NOTE_RETRY_MS = 5000;

export function TakeReview({ id, isBest, note, onChanged, onNoteFailedChange, noteGuard }: Props) {
  const { colors } = useTheme();
  const [text, setText] = useState(note ?? '');
  // What the database holds; undefined after a failed write (unknown, so the next save always writes).
  const saved = useRef<string | null | undefined>(normalizeTakeNote(note ?? ''));
  const latest = useRef(text);
  const idRef = useRef(id);
  useEffect(() => {
    latest.current = text;
    idRef.current = id;
  }, [text, id]);

  // The last save did not reach storage (e.g. a full phone): said under the field and retried on a
  // timer until a save works, so the user never leaves thinking the note was stored.
  const [failed, setFailed] = useState(false);
  const failing = useRef(false);
  const discarded = useRef(false);
  const mounted = useRef(true);
  /** The save that is writing now, if any: Try again waits for it before saving again. */
  const inFlight = useRef<Promise<boolean> | null>(null);

  const saveNote = useCallback((): Promise<boolean> => {
    if (discarded.current) return Promise.resolve(true);
    const next = normalizeTakeNote(latest.current);
    if (next === saved.current) return inFlight.current ?? Promise.resolve(!failing.current);
    saved.current = next;
    const value = latest.current;
    const run = (async () => {
      try {
        await (await getRepositories()).recordings.setNote(idRef.current, value);
        failing.current = false;
        // The Takes list shows the new note even when it loaded while this save was still running
        // (the save on leaving the screen).
        useSession.getState().takesChanged();
        if (mounted.current) setFailed(false);
        return true;
      } catch (e) {
        saved.current = undefined; // unknown: retry on the next save, even for an empty note
        // Logged once per run of failures, not on every retry.
        if (!failing.current) logDiagnostic('storage', 'take_note_failed', e);
        failing.current = true;
        if (mounted.current && !discarded.current) setFailed(true);
        return false;
      }
    })();
    inFlight.current = run;
    void run.then(() => {
      if (inFlight.current === run) inFlight.current = null;
    });
    return run;
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void saveNote();
    };
  }, [saveNote]);
  useEffect(() => {
    if (!failed) return;
    const timer = setInterval(() => void saveNote(), NOTE_RETRY_MS);
    return () => clearInterval(timer);
  }, [failed, saveNote]);
  useAnnounce(failed ? t('editor.notSaved') : null);
  const onFailedChange = useRef(onNoteFailedChange);
  useEffect(() => {
    onFailedChange.current = onNoteFailedChange;
  }, [onNoteFailedChange]);
  useEffect(() => onFailedChange.current?.(failed), [failed]);
  // Gone (the take was deleted or the screen left): nothing here holds leaving any more.
  useEffect(() => () => onFailedChange.current?.(false), []);
  useImperativeHandle(
    noteGuard,
    () => ({
      saveNow: async () => {
        if (inFlight.current) await inFlight.current;
        return saveNote();
      },
      discard: () => {
        discarded.current = true;
        setFailed(false);
      },
    }),
    [saveNote],
  );
  // Also saved shortly after typing stops: a killed app (crash, force stop, low memory) gets no blur
  // or background event, and the note would be lost (found by E2E flow 18).
  useEffect(() => {
    const timer = setTimeout(() => void saveNote(), NOTE_AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [text, saveNote]);
  // Going to the background does not blur the field on iOS, and the OS may then kill the app.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void saveNote();
    });
    return () => sub.remove();
  }, [saveNote]);

  // Shown state toggles at once and writes run in order, so a quick double tap ends where the
  // second tap left it (code review 2026-12-09 #7). The prop takes over again once no write is pending.
  const [best, setBestShown] = useState(isBest);
  const bestRef = useRef(isBest);
  const pending = useRef(0);
  const writes = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (pending.current === 0) {
      bestRef.current = isBest;
      setBestShown(isBest);
    }
  }, [isBest]);

  const toggleBest = () => {
    const next = !bestRef.current;
    bestRef.current = next;
    setBestShown(next);
    pending.current += 1;
    writes.current = writes.current
      .then(async () => {
        const repos = await getRepositories();
        try {
          await repos.recordings.setBest(id, next);
        } catch (e) {
          logDiagnostic('storage', 'take_best_failed', e);
          // Show what is stored, not what was asked for.
          const stored = (await repos.recordings.get(id).catch(() => null))?.isBest ?? !next;
          bestRef.current = stored;
          setBestShown(stored);
        }
      })
      .catch((e: unknown) => logDiagnostic('storage', 'take_best_failed', e))
      .finally(() => {
        pending.current -= 1;
        onChanged();
      });
  };

  return (
    <View style={styles.wrap}>
      <Button
        testID="take-best"
        label={best ? t('preview.bestOn') : t('preview.bestOff')}
        icon={best ? 'star' : 'star-outline'}
        variant="secondary"
        selected={best}
        accessibilityHint={t('preview.bestHint')}
        onPress={toggleBest}
      />
      <TextInput
        testID="take-note"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        value={text}
        onChangeText={setText}
        onEndEditing={() => void saveNote()}
        onBlur={() => void saveNote()}
        placeholder={t('preview.notePlaceholder')}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('preview.noteLabel')}
        maxLength={TAKE_NOTE_MAX}
        multiline
        style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.inputBorder }, contentDirectionStyle(text)]}
      />
      {failed ? (
        <Text testID="take-note-not-saved" variant="caption" muted accessibilityLiveRegion="polite">
          {t('editor.notSaved')}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  input: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 16 },
});
