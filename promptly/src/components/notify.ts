import { Alert } from 'react-native';

import { t } from '../localization/i18n';

/**
 * One-button notice: `notify(message)` or `notify(message, title)`, shown like
 * `Alert.alert(message)` / `Alert.alert(title, message)`. Always pass buttons to Alert.alert:
 * without them Android shows react-native's English "OK" in every language.
 */
export function notify(message: string, title?: string): void {
  const ok = [{ text: t('common.ok') }];
  if (title === undefined) Alert.alert(message, undefined, ok);
  else Alert.alert(title, message, ok);
}
