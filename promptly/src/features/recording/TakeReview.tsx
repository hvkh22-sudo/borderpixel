import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '../../components/Button';
import { t } from '../../localization/i18n';
import { contentDirectionStyle } from '../../localization/layoutDirection';
import { getRepositories } from '../../services/db';
import { logDiagnostic } from '../../services/diagnosticsLog';
import { TAKE_NOTE_MAX, normalizeTakeNote } from '../../storage/repositories';
import { useTheme } from '../../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, spacing } from '../../theme/tokens';

interface Props {
  id: string;
  isBest: boolean;
  note: string | null;
  /** Called after the best mark changed, so the screen reloads the take. */
  onChanged(): void;
}

/**
 * Take screen: mark the best take and keep a short private note. The note saves when editing
 * ends, when the app goes to the background and when the screen goes away, so neither a quick
 * back swipe nor the OS killing a backgrounded app loses it.
 */
/** Same pause as the script editor's autosave. */
const NOTE_AUTOSAVE_MS = 600;

export function TakeReview({ id, isBest, note, onChanged }: Props) {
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

  const saveNote = useCallback(async () => {
    const next = normalizeTakeNote(latest.current);
    if (next === saved.current) return;
    saved.current = next;
    try {
      await (await getRepositories()).recordings.setNote(idRef.current, latest.current);
    } catch (e) {
      saved.current = undefined; // unknown: retry on the next save, even for an empty note
      logDiagnostic('storage', 'take_note_failed', e);
    }
  }, []);
  useEffect(() => () => void saveNote(), [saveNote]);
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
        style={[styles.input, { color: colors.text, backgroundColor: colors.surface, borderColor: colors.border }, contentDirectionStyle(text)]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  input: { minHeight: 48, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 16 },
});
