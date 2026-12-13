/**
 * The support e-mail that Help › Contact support opens in the user's own mail app (B34). The user
 * sees the whole message and sends it themselves, so nothing reaches a new processor. The body
 * carries only the app version, the OS and the device model, never script text, a user-chosen
 * device name, a purchase ID or a locale, and it says the details can be deleted.
 */
import { t } from '../../localization/i18n';

export interface SupportEmailFacts {
  /** "1.0.0 (42)": marketing version and build. */
  appVersion: string;
  /** "iOS 18.2", "Android 15 (API 35)". */
  os: string;
  /** "iPhone", "iPad" or the Android maker and model ("Google Pixel 8"). */
  device: string;
}

/** The subset of React Native's Platform this needs (injected so it stays pure and testable). */
export interface PlatformLike {
  os: string;
  version: string | number | undefined;
  isPad: boolean;
  /** Android: Release, Manufacturer, Model. iOS has no model here, only the device class. */
  constants: { Release?: string; Manufacturer?: string; Model?: string };
}

const DASH = '—';

export function supportEmailFacts(platform: PlatformLike, app: { version: string | null; build: string | null }): SupportEmailFacts {
  const appVersion = app.version ? (app.build ? `${app.version} (${app.build})` : app.version) : DASH;
  const version = platform.version == null || platform.version === '' ? null : String(platform.version);
  if (platform.os === 'android') {
    const release = platform.constants.Release;
    const os = `Android${release ? ` ${release}` : ''}${version ? ` (API ${version})` : ''}`;
    const maker = platform.constants.Manufacturer?.trim() ?? '';
    const model = platform.constants.Model?.trim() ?? '';
    const device = model ? (maker && !model.toLowerCase().startsWith(maker.toLowerCase()) ? `${maker} ${model}` : model) : maker || DASH;
    return { appVersion, os, device };
  }
  if (platform.os === 'ios') {
    // Only the class: the exact model needs a native module, and the device *name* is personal.
    return { appVersion, os: `${platform.isPad ? 'iPadOS' : 'iOS'}${version ? ` ${version}` : ''}`, device: platform.isPad ? 'iPad' : 'iPhone' };
  }
  return { appVersion, os: `${platform.os}${version ? ` ${version}` : ''}`, device: DASH };
}

/** A mailto: URL with an encoded subject and a body that leaves room to write first. */
export function supportEmailUrl(address: string, facts: SupportEmailFacts): string {
  const body = [
    '',
    '',
    '',
    '---',
    t('help.emailDetails'),
    t('help.emailAppVersion', { v: facts.appVersion }),
    t('help.emailOs', { v: facts.os }),
    t('help.emailDevice', { v: facts.device }),
  ].join('\n');
  return `mailto:${address}?subject=${encodeURIComponent(t('help.emailSubject'))}&body=${encodeURIComponent(body)}`;
}
