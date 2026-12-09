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
  // Going to the background does not blur the field on iOS, and the OS may then kill the app.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') void saveNote();
    });
    return () => sub.remove();
  }, [saveNote]);

  const toggleBest = async () => {
    try {
      await (await getRepositories()).recordings.setBest(id, !isBest);
    } catch (e) {
      logDiagnostic('storage', 'take_best_failed', e);
    }
    onChanged();
  };

  return (
    <View style={styles.wrap}>
      <Button
        testID="take-best"
        label={isBest ? t('preview.bestOn') : t('preview.bestOff')}
        icon={isBest ? 'star' : 'star-outline'}
        variant="secondary"
        selected={isBest}
        accessibilityHint={t('preview.bestHint')}
        onPress={() => void toggleBest()}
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
