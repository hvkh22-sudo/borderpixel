import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Card } from '../components/Card';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { templatesFor, type ScriptTemplate } from '../features/scripts/templates';
import { useSingleFlight } from '../hooks/useSingleFlight';
import { currentLanguage, t } from '../localization/i18n';
import { track } from '../services/analytics';
import { getRepositories } from '../services/db';
import { useFirstRun } from '../state/firstRun';
import { spacing } from '../theme/tokens';

/** New video › Start from a template: proven structures with blanks to fill in (no AI). */
export default function Templates() {
  const once = useSingleFlight();
  const templates = templatesFor(currentLanguage());

  const use = async (tpl: ScriptTemplate) => {
    const repos = await getRepositories();
    const s = await repos.scripts.create({ title: tpl.title, body: tpl.body });
    track({ name: 'script_created', source: 'template' });
    useFirstRun.getState().complete('firstScriptCreated');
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
          onPress={once(() => use(tpl), 'create_from_template')}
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
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
});
