import { I18nManager } from 'react-native';

import { setLanguage } from '../i18n';
import {
  bidiIsolate,
  contentDirectionStyle,
  contentTextStyle,
  createLayoutDirectionSync,
  localeIsRtl,
  ltrIsolate,
  syncLayoutDirection,
  type DirectionManager,
} from '../layoutDirection';

function manager(isRTL: boolean): DirectionManager & { allowRTL: jest.Mock; forceRTL: jest.Mock } {
  return { isRTL, allowRTL: jest.fn(), forceRTL: jest.fn() };
}

describe('syncLayoutDirection', () => {
  afterEach(() => setLanguage('en'));

  it('does nothing when layout already matches the UI language', () => {
    setLanguage('he');
    const m = manager(true);
    expect(syncLayoutDirection(m)).toBe(false);
    expect(m.allowRTL).not.toHaveBeenCalled();
    setLanguage('en');
    expect(syncLayoutDirection(manager(false))).toBe(false);
  });

  it('enables RTL for a Hebrew UI', () => {
    setLanguage('he');
    const m = manager(false);
    expect(syncLayoutDirection(m)).toBe(true);
    expect(m.allowRTL).toHaveBeenCalledWith(true);
    expect(m.forceRTL).toHaveBeenCalledWith(true);
  });

  it('disables mirroring when the UI falls back to English on an RTL device', () => {
    setLanguage('fa'); // Persian: right-to-left, but no Persian UI yet
    const m = manager(true);
    expect(syncLayoutDirection(m)).toBe(true);
    expect(m.allowRTL).toHaveBeenCalledWith(false);
    expect(m.forceRTL).toHaveBeenCalledWith(false);
  });

  it('mirrors for the Arabic UI', () => {
    setLanguage('ar-EG');
    const m = manager(false);
    expect(syncLayoutDirection(m)).toBe(true);
    expect(m.forceRTL).toHaveBeenCalledWith(true);
  });
});

describe('syncLayoutDirection with the device direction known', () => {
  afterEach(() => setLanguage('en'));

  it('does not persist a forced RTL when the device locale already lays out right to left', () => {
    // Forced RTL outlives the language: after the phone goes back to English the layout would stay mirrored.
    setLanguage('he');
    const m = manager(false);
    expect(syncLayoutDirection(m, true)).toBe(true);
    expect(m.allowRTL).toHaveBeenCalledWith(true);
    expect(m.forceRTL).toHaveBeenCalledWith(false);
    expect(m.forceRTL).not.toHaveBeenCalledWith(true);
  });

  it('still forces RTL when the UI is Hebrew but the device\'s first language is left to right', () => {
    setLanguage('he'); // e.g. device languages [ru, he]: no Russian UI, so Hebrew
    const m = manager(false);
    expect(syncLayoutDirection(m, false)).toBe(true);
    expect(m.forceRTL).toHaveBeenCalledWith(true);
  });

  it('keeps the Persian device unmirrored (English UI on an RTL device)', () => {
    setLanguage('fa');
    const m = manager(true);
    expect(syncLayoutDirection(m, true)).toBe(true);
    expect(m.allowRTL).toHaveBeenCalledWith(false);
    expect(m.forceRTL).toHaveBeenCalledWith(false);
  });
});

describe('localeIsRtl', () => {
  it('uses the text direction the device reports, else the language code', () => {
    expect(localeIsRtl({ languageCode: 'en', textDirection: 'rtl' })).toBe(true);
    expect(localeIsRtl({ languageCode: 'he', textDirection: 'ltr' })).toBe(false);
    expect(localeIsRtl({ languageCode: 'he' })).toBe(true);
    expect(localeIsRtl({ languageCode: 'iw' })).toBe(true); // legacy Android code for Hebrew
    expect(localeIsRtl({ languageCode: 'fa', textDirection: null })).toBe(true);
    expect(localeIsRtl({ languageCode: 'en' })).toBe(false);
    expect(localeIsRtl(undefined)).toBe(false);
  });
});

/**
 * Android recreates MainActivity when the phone language changes and the root remounts in the same
 * JS runtime: strings switch, but JS I18nManager.isRTL is a constant read at bundle load while the
 * new native surface reads the direction afresh.
 */
describe('createLayoutDirectionSync (root mounts in one JS runtime)', () => {
  afterEach(() => setLanguage('en'));

  it('first mount (cold start): a mismatch is written for the next launch, no reload', () => {
    setLanguage('fa');
    const m = manager(true);
    const sync = createLayoutDirectionSync(m);
    expect(sync(true)).toBe('next-launch');
    expect(m.allowRTL).toHaveBeenCalledWith(false);
    expect(m.forceRTL).toHaveBeenCalledWith(false);
  });

  it('first mount with layout matching the UI: nothing to do', () => {
    setLanguage('he');
    const m = manager(true);
    expect(createLayoutDirectionSync(m)(true)).toBe('unchanged');
    expect(m.allowRTL).not.toHaveBeenCalled();
    expect(m.forceRTL).not.toHaveBeenCalled();
  });

  it('remount after the phone switched English -> Hebrew: reloads, without persisting a forced RTL', () => {
    const m = manager(false); // JS isRTL cached at bundle load (English)
    const sync = createLayoutDirectionSync(m);
    expect(sync(false)).toBe('unchanged');
    setLanguage('he');
    expect(sync(true)).toBe('reload');
    expect(m.allowRTL).toHaveBeenLastCalledWith(true);
    expect(m.forceRTL).toHaveBeenLastCalledWith(false);
    expect(m.forceRTL).not.toHaveBeenCalledWith(true);
  });

  it('remount after the phone switched Hebrew -> English: reloads to an unmirrored layout', () => {
    setLanguage('he');
    const m = manager(true);
    const sync = createLayoutDirectionSync(m);
    expect(sync(true)).toBe('unchanged');
    setLanguage('en');
    expect(sync(false)).toBe('reload');
    expect(m.allowRTL).toHaveBeenLastCalledWith(false);
    expect(m.forceRTL).toHaveBeenLastCalledWith(false);
  });

  it('remount after the phone switched English -> Persian: the native layout mirrors, so reload to keep it LTR', () => {
    const m = manager(false);
    const sync = createLayoutDirectionSync(m);
    expect(sync(false)).toBe('unchanged');
    setLanguage('fa'); // no Persian UI: English text
    expect(sync(true)).toBe('reload');
    expect(m.allowRTL).toHaveBeenLastCalledWith(false);
    expect(m.forceRTL).toHaveBeenLastCalledWith(false);
  });

  it('remount with no direction change (StrictMode double effect, or English -> German): no reload', () => {
    const m = manager(false);
    const sync = createLayoutDirectionSync(m);
    expect(sync(false)).toBe('unchanged');
    setLanguage('de');
    expect(sync(false)).toBe('unchanged');
    expect(sync(false)).toBe('unchanged');
    expect(m.allowRTL).not.toHaveBeenCalled();
  });

  it('remount on the same RTL device keeps the cold-start mismatch for the next launch (no reload loop)', () => {
    setLanguage('fa');
    const m = manager(true);
    const sync = createLayoutDirectionSync(m);
    expect(sync(true)).toBe('next-launch');
    expect(sync(true)).toBe('next-launch');
  });
});

describe('contentDirectionStyle', () => {
  it('aligns inputs to the physical edge of the text direction (TextInput does not swap in RTL)', () => {
    expect(contentDirectionStyle('שלום עולם', true)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentDirectionStyle('Hello', true)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
    expect(contentDirectionStyle('שלום עולם', false)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentDirectionStyle('Hello', false)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
  });

  it('follows the dominant script, like the prompter: a Hebrew script that opens with a Latin title is right-to-left', () => {
    expect(contentDirectionStyle('Camfident: שלום לכולם וברוכים הבאים', false)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentDirectionStyle('שלום! Today we talk about lighting for video', true)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
  });

  it('empty text follows the UI direction so the placeholder reads right', () => {
    expect(contentDirectionStyle('', true)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentDirectionStyle('', false)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
  });
});

describe('contentTextStyle', () => {
  afterEach(() => jest.restoreAllMocks());

  it('in an LTR layout, puts RTL titles on the right and Latin titles on the left', () => {
    expect(contentTextStyle('שלום עולם', false)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentTextStyle('Product launch', false)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
  });

  it('in an RTL layout, flips the value because <Text> swaps left/right (lands on the same physical edge)', () => {
    // Hebrew title: physical right, which is the start edge in RTL, i.e. 'left' after RN's swap.
    expect(contentTextStyle('שלום עולם', true)).toEqual({ writingDirection: 'rtl', textAlign: 'left' });
    // Latin title in a Hebrew UI: physical left, i.e. 'right' after RN's swap.
    expect(contentTextStyle('Product launch', true)).toEqual({ writingDirection: 'ltr', textAlign: 'right' });
  });

  it('defaults to the layout direction in effect', () => {
    jest.replaceProperty(I18nManager, 'isRTL', true);
    expect(contentTextStyle('Product launch')).toEqual({ writingDirection: 'ltr', textAlign: 'right' });
    jest.replaceProperty(I18nManager, 'isRTL', false);
    expect(contentTextStyle('Product launch')).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
  });
});

describe('bidiIsolate', () => {
  it('wraps the text in FSI/PDI so it keeps its own direction inside UI copy', () => {
    expect(bidiIsolate('שלום')).toBe('\u2068שלום\u2069');
    expect(bidiIsolate('Launch')).toBe('\u2068Launch\u2069');
  });
});

describe('ltrIsolate', () => {
  it('wraps the text in LRI/PDI so technical text stays left-to-right inside RTL copy', () => {
    // FSI would resolve '1080×1920' by its first strong character, so a detail that starts with a digit is forced LTR.
    expect(ltrIsolate('1080×1920, 2000 ms')).toBe('\u20661080×1920, 2000 ms\u2069');
    expect(ltrIsolate('360×640 → 360×640')).toBe('\u2066360×640 → 360×640\u2069');
  });
});
