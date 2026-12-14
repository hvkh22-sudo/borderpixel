import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { useAnnounce } from '../hooks/useAnnounce';
import { contentDirectionStyle } from '../localization/layoutDirection';
import { FOLDER_NAME_MAX, folderNameKey, normalizeFolderName } from '../storage/repositories';
import { useTheme } from '../theme/ThemeProvider';
import { MAX_FONT_SCALE, radius, spacing } from '../theme/tokens';
import { Button } from './Button';
import { Text } from './Text';

interface Props {
  placeholder: string;
  submitLabel: string;
  cancelLabel: string;
  initial?: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
  /** Names already in use (compared ignoring letter case): such a name is refused with `takenMessage`. */
  takenNames?: readonly string[];
  takenMessage?: string;
}

/** Single-line name input for a Sheet (Alert.prompt is iOS-only). */
export function NameForm({ placeholder, submitLabel, cancelLabel, initial = '', onSubmit, onCancel, takenNames, takenMessage }: Props) {
  const { colors } = useTheme();
  const [value, setValue] = useState(initial);
  const clean = normalizeFolderName(value);
  const taken = !!clean && !!takenNames?.some((n) => folderNameKey(n) === folderNameKey(clean));
  const valid = !!clean && !taken;
  useAnnounce(taken ? takenMessage : null);
  const submit = () => valid && onSubmit(clean);
  return (
    <View style={styles.wrap}>
      <TextInput
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        testID="name-form-input"
        value={value}
        onChangeText={setValue}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={placeholder}
        autoFocus
        maxLength={FOLDER_NAME_MAX}
        returnKeyType="done"
        onSubmitEditing={submit}
        style={[styles.input, { color: colors.text, backgroundColor: colors.background, borderColor: colors.inputBorder }, contentDirectionStyle(value)]}
      />
      {taken && takenMessage ? (
        <Text testID="name-form-taken" variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
          {takenMessage}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <Button testID="name-form-cancel" label={cancelLabel} variant="ghost" onPress={onCancel} style={styles.flex} />
        <Button testID="name-form-submit" label={submitLabel} onPress={submit} disabled={!valid} style={styles.flex} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: spacing.md, paddingBottom: spacing.sm },
  input: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: spacing.md, fontSize: 17 },
  buttons: { flexDirection: 'row', gap: spacing.md },
});
