import {
  COMPACT_EDITOR_FONT_SCALE,
  COMPACT_EDITOR_MIN_SPACE,
  shouldUseCompactEditor,
} from '../editorLayout';

const tall = { windowHeight: 844, keyboardHeight: 336 };

describe('shouldUseCompactEditor', () => {
  it('never compacts with the keyboard down', () => {
    expect(shouldUseCompactEditor({ keyboardUp: false, fontScale: 1.8, windowHeight: 640, keyboardHeight: 275 })).toBe(false);
    expect(shouldUseCompactEditor({ keyboardUp: false, fontScale: 1, windowHeight: 390, keyboardHeight: 0 })).toBe(false);
  });

  it('keeps the large-text rule', () => {
    expect(shouldUseCompactEditor({ keyboardUp: true, fontScale: 1.8, ...tall })).toBe(true);
    expect(shouldUseCompactEditor({ keyboardUp: true, fontScale: COMPACT_EDITOR_FONT_SCALE, ...tall })).toBe(false);
  });

  it('keeps the normal layout on a tall phone at the default text size', () => {
    expect(shouldUseCompactEditor({ keyboardUp: true, fontScale: 1, ...tall })).toBe(false);
  });

  it('compacts a short Android phone (360x640) with the keyboard up at the default text size', () => {
    expect(shouldUseCompactEditor({ keyboardUp: true, fontScale: 1, windowHeight: 640, keyboardHeight: 275 })).toBe(true);
  });

  it('compacts a phone in landscape, even when the keyboard height is unknown', () => {
    expect(shouldUseCompactEditor({ keyboardUp: true, fontScale: 1, windowHeight: 390, keyboardHeight: 200 })).toBe(true);
    expect(shouldUseCompactEditor({ keyboardUp: true, fontScale: 1, windowHeight: 390, keyboardHeight: 0 })).toBe(true);
  });

  it('compacts below the threshold, not at it', () => {
    const at = { keyboardUp: true, fontScale: 1, windowHeight: COMPACT_EDITOR_MIN_SPACE + 300, keyboardHeight: 300 };
    expect(shouldUseCompactEditor(at)).toBe(false);
    expect(shouldUseCompactEditor({ ...at, keyboardHeight: 301 })).toBe(true);
  });
});
