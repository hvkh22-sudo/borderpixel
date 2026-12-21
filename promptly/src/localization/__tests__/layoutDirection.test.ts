import { I18nManager } from 'react-native';

import { setLanguage } from '../i18n';
import { bidiIsolate, contentDirectionStyle, contentTextStyle, syncLayoutDirection, type DirectionManager } from '../layoutDirection';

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

describe('contentDirectionStyle', () => {
  it('aligns inputs to the physical edge of the text direction (TextInput does not swap in RTL)', () => {
    expect(contentDirectionStyle('שלום עולם', true)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentDirectionStyle('Hello', true)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
    expect(contentDirectionStyle('שלום עולם', false)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
    expect(contentDirectionStyle('Hello', false)).toEqual({ writingDirection: 'ltr', textAlign: 'left' });
  });

  it('follows the dominant script, like the prompter: a Hebrew script that opens with a Latin title is right-to-left', () => {
    expect(contentDirectionStyle('Promptly: שלום לכולם וברוכים הבאים', false)).toEqual({ writingDirection: 'rtl', textAlign: 'right' });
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
