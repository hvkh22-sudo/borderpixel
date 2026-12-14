/**
 * @jest-environment node
 */
/* Analytics stay off until settings say otherwise; Delete all keeps the device speech language. */
describe('analytics opt-out', () => {
  it('sends nothing before settings have loaded', () => {
    jest.isolateModules(() => {
      const a = require('../analytics');
      const sink = jest.fn();
      a.setAnalyticsSink(sink);
      // A fresh module instance (the test setup enabled only the shared one) is opted out.
      a.track({ name: 'app_open' });
      expect(sink).not.toHaveBeenCalled();
      a.setAnalyticsEnabled(true);
      a.track({ name: 'app_open' });
      expect(sink).toHaveBeenCalledTimes(1);
    });
  });
});

describe('settings reset', () => {
  it('keeps the device speech language instead of falling back to en-US', () => {
    jest.isolateModules(() => {
      jest.doMock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'he', languageTag: 'he' }] }));
      const { useSettings } = require('../../state/settings');
      useSettings.getState().hydrate({ speechLocale: 'he-IL', analyticsEnabled: true });
      useSettings.getState().reset();
      expect(useSettings.getState().speechLocale).toBe('he-IL');
      expect(useSettings.getState().analyticsEnabled).toBe(false);
    });
  });
});

/* B97: funnel events are enum-only and every funnel event is emitted somewhere in the app. */
describe('funnel events', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const srcDir = path.join(__dirname, '../..');
  const analyticsSource = fs.readFileSync(path.join(__dirname, '../analytics.ts'), 'utf8');

  it('event fields carry no free text: no field is typed `string`', () => {
    const start = analyticsSource.indexOf('export type AnalyticsEvent =');
    const union = analyticsSource.slice(start, analyticsSource.indexOf(';\n', start));
    expect(union).toContain("name: 'paywall_dismissed'");
    expect(union).not.toMatch(/\bstring\b/);
    expect(union).not.toMatch(/\b(text|title|body|transcript|email|message|uri|path)\s*:/i);
  });

  it('every funnel event is emitted outside analytics.ts and the tests', () => {
    const { FUNNEL_EVENTS } = require('../analytics') as typeof import('../analytics');
    const files = (dir: string): string[] =>
      fs.readdirSync(dir).flatMap((name) => {
        const p = path.join(dir, name);
        if (name === '__tests__' || name === 'node_modules') return [];
        return fs.statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) ? [p] : [];
      });
    const code = files(srcDir)
      .filter((p) => !p.endsWith(path.join('services', 'analytics.ts')))
      .map((p) => fs.readFileSync(p, 'utf8'))
      .join('\n');
    const missing = FUNNEL_EVENTS.filter((e) => !new RegExp(`name:\\s*['"]${e}['"]`).test(code));
    expect(missing).toEqual([]);
  });

  it('the funnel spec documents every funnel event', () => {
    const { FUNNEL_EVENTS } = require('../analytics') as typeof import('../analytics');
    const doc = fs.readFileSync(path.join(srcDir, '../docs/business/funnel-events.md'), 'utf8');
    expect(FUNNEL_EVENTS.filter((e) => !doc.includes(`\`${e}\``))).toEqual([]);
  });
});
