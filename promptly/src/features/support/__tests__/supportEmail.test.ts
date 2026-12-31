import { setLanguage } from '../../../localization/i18n';
import { supportEmailFacts, supportEmailUrl } from '../supportEmail';

const facts = { appVersion: '1.0.0 (42)', os: 'iOS 18.2', device: 'iPhone' };

function parse(url: string) {
  const m = /^mailto:([^?]+)\?subject=([^&]*)&body=(.*)$/.exec(url);
  if (!m) throw new Error(`not a mailto URL with subject and body: ${url}`);
  return { to: m[1], subject: decodeURIComponent(m[2]!), body: decodeURIComponent(m[3]!) };
}

afterEach(() => setLanguage('en'));

describe('support e-mail prefill', () => {
  it('opens a mail to support with a subject and only the app version, OS and device model', () => {
    const mail = parse(supportEmailUrl('help@example.com', facts));
    expect(mail.to).toBe('help@example.com');
    expect(mail.subject).toBe('Camfident support');
    // Room to write first; the details come last and say they can be deleted.
    expect(mail.body).toBe(['', '', '', '---', 'Technical details (you can delete them):', 'App version: 1.0.0 (42)', 'Operating system: iOS 18.2', 'Device: iPhone'].join('\n'));
  });

  it('encodes every reserved character, so the body and subject arrive intact', () => {
    const url = supportEmailUrl('help@example.com', { appVersion: '1.0 & more', os: 'Android 15 (API 35)', device: 'Google Pixel 8?' });
    expect(url).not.toMatch(/[\s\n]/);
    expect(url.split('&')).toHaveLength(2);
    expect(parse(url).body).toContain('Device: Google Pixel 8?');
    expect(parse(url).body).toContain('App version: 1.0 & more');
  });

  it('is written in the app language', () => {
    setLanguage('he');
    const mail = parse(supportEmailUrl('help@example.com', facts));
    expect(mail.subject).not.toBe('Camfident support');
    expect(mail.body).toContain('1.0.0 (42)');
  });
});

describe('support e-mail facts', () => {
  it('iPhone: app version with build, iOS version, and the device class only', () => {
    expect(
      supportEmailFacts({ os: 'ios', version: '18.2', isPad: false, constants: {} }, { version: '1.0.0', build: '42' }),
    ).toEqual({ appVersion: '1.0.0 (42)', os: 'iOS 18.2', device: 'iPhone' });
    expect(supportEmailFacts({ os: 'ios', version: '18.2', isPad: true, constants: {} }, { version: '1.0.0', build: '42' })).toMatchObject({
      os: 'iPadOS 18.2',
      device: 'iPad',
    });
  });

  it('Android: release and API level, and maker and model (never a user-chosen device name)', () => {
    expect(
      supportEmailFacts(
        { os: 'android', version: 35, isPad: false, constants: { Release: '15', Manufacturer: 'Google', Model: 'Pixel 8' } },
        { version: '1.0.0', build: '7' },
      ),
    ).toEqual({ appVersion: '1.0.0 (7)', os: 'Android 15 (API 35)', device: 'Google Pixel 8' });
    // A model name that already starts with the maker is not doubled.
    expect(
      supportEmailFacts({ os: 'android', version: 34, isPad: false, constants: { Release: '14', Manufacturer: 'samsung', Model: 'samsung SM-S911B' } }, { version: '1', build: null }).device,
    ).toBe('samsung SM-S911B');
  });

  it('falls back to a dash when a fact is missing', () => {
    expect(supportEmailFacts({ os: 'android', version: 34, isPad: false, constants: {} }, { version: null, build: null })).toEqual({
      appVersion: '—',
      os: 'Android (API 34)',
      device: '—',
    });
  });
});
