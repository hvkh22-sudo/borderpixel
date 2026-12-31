import { router, Stack } from 'expo-router';

import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { t } from '../localization/i18n';

/**
 * Any camfident:// path the app does not know (an old or mistyped link) lands here instead of
 * Expo Router's default "Unmatched Route" developer screen. Links to a deleted item have their own
 * not-found states on the screens they open (take, export, captions, editor, prepare, record).
 */
export default function NotFound() {
  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ title: '' }} />
      <Text testID="notfound-title" variant="headline" accessibilityRole="header" center>
        {t('errors.linkNotFoundTitle')}
      </Text>
      <Text muted center accessibilityLiveRegion="polite">
        {t('errors.linkNotFoundBody')}
      </Text>
      {/* Return to the Home already in the stack (initialRouteName 'index' puts it under a cold-start
          link) rather than replacing this screen with a second Home: Back from Home then leaves the
          app, and screens a warm link opened over are dropped. With no Home in the stack,
          dismissTo replaces this screen, so Back never returns to the dead link either way. */}
      <Button testID="notfound-home" label={t('errors.goHome')} variant="secondary" onPress={() => router.dismissTo('/')} />
    </Screen>
  );
}
