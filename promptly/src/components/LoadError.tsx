import { t } from '../localization/i18n';
import { Button } from './Button';
import { Card } from './Card';
import { Text } from './Text';

/**
 * A screen's data could not be read (e.g. a storage error): says so and offers Retry, instead of
 * an empty list that looks like lost data. Same wording and layout as Home's load error.
 */
export function LoadError({ onRetry, testID }: { onRetry: () => void; testID: string }) {
  return (
    <Card>
      <Text variant="callout" accessibilityLiveRegion="polite">
        {t('errors.generic')}
      </Text>
      <Button testID={testID} label={t('common.retry')} variant="secondary" onPress={onRetry} />
    </Card>
  );
}
