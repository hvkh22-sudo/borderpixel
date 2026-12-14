import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Screen } from '../components/Screen';
import { Sheet } from '../components/Sheet';
import { Text } from '../components/Text';
import { templatesFor, type ScriptTemplate } from '../features/scripts/templates';
import { useSingleFlight } from '../hooks/useSingleFlight';
import { currentLanguage, t } from '../localization/i18n';
import { track } from '../services/analytics';
import { getRepositories } from '../services/db';
import { useFirstRun } from '../state/firstRun';
import { spacing } from '../theme/tokens';

/**
 * New video › Start from a template: proven structures with blanks to fill in (no AI).
 * Tapping a card opens a preview of the whole body; the script is created (and `script_created`
 * fires) only on "Use template". The list itself is what the store screenshot captures.
 */
export default function Templates() {
  const once = useSingleFlight();
  const templates = templatesFor(currentLanguage());
  const [preview, setPreview] = useState<ScriptTemplate | null>(null);

  const use = async (tpl: ScriptTemplate) => {
    const repos = await getRepositories();
    const s = await repos.scripts.create({ title: tpl.title, body: tpl.body });
    track({ name: 'script_created', source: 'template' });
    useFirstRun.getState().complete('firstScriptCreated');
    setPreview(null);
    router.replace(`/scripts/${s.id}`);
  };

  return (
    <Screen>
      <Text muted>{t('templates.intro')}</Text>
      {templates.map((tpl) => (
        <Card
          key={tpl.id}
          testID={`template-${tpl.id}`}
          accessibilityLabel={`${tpl.title}, ${t('templates.length', { n: tpl.targetSec })}`}
          accessibilityHint={tpl.description}
          onPress={() => setPreview(tpl)}
        >
          <View style={styles.row}>
            <Text variant="headline" style={styles.flex}>
              {tpl.title}
            </Text>
            <Text variant="caption" muted>
              {t('templates.length', { n: tpl.targetSec })}
            </Text>
          </View>
          <Text variant="caption" muted>
            {tpl.description}
          </Text>
        </Card>
      ))}
      <Sheet visible={!!preview} onClose={() => setPreview(null)} title={preview?.title}>
        {preview ? (
          <View style={styles.preview}>
            <Text variant="caption" muted>
              {`${t('templates.length', { n: preview.targetSec })} · ${preview.description}`}
            </Text>
            <Text testID="template-preview-body" selectable>
              {preview.body}
            </Text>
            <Button
              testID="template-use"
              label={t('templates.use')}
              accessibilityHint={t('templates.useHint')}
              onPress={once(() => use(preview), 'create_from_template')}
            />
            <Button testID="template-cancel" variant="ghost" label={t('common.cancel')} onPress={() => setPreview(null)} />
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  preview: { gap: spacing.md, paddingBottom: spacing.sm },
});
