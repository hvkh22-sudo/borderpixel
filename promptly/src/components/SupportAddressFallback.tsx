import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';

import { useAnnounce } from '../hooks/useAnnounce';
import { t } from '../localization/i18n';
import { Button } from './Button';
import { Card } from './Card';
import { Text } from './Text';

interface Props {
  /** The support address to show and copy. */
  address: string;
  /** Prefix for the end-to-end test ids: `<prefix>-contact-fallback` and `<prefix>-copy-address`. */
  testIDPrefix: string;
}

/**
 * Shown when a mailto: link could not open (no mail app set up): the support address,
 * selectable, with a button that copies it.
 */
export function SupportAddressFallback({ address, testIDPrefix }: Props) {
  const [notice, setNotice] = useState<string | null>(null);
  // VoiceOver ignores the live region below: the message is announced once when the card appears.
  useAnnounce(t('help.contactFallback'));
  useAnnounce(notice);

  const copy = async () => {
    // Cleared first so a second copy is announced again.
    setNotice(null);
    try {
      await Clipboard.setStringAsync(address);
      setNotice(t('help.addressCopied'));
    } catch {
      setNotice(t('help.addressCopyFailed'));
    }
  };

  return (
    <Card testID={`${testIDPrefix}-contact-fallback`}>
      <Text accessibilityLiveRegion="polite">{t('help.contactFallback')}</Text>
      <Text variant="headline" selectable>
        {address}
      </Text>
      <Button testID={`${testIDPrefix}-copy-address`} label={t('help.copyAddress')} icon="copy-outline" variant="secondary" onPress={() => void copy()} />
      {notice ? (
        <Text variant="caption" center accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
    </Card>
  );
}
