/**
 * The preview must lay a cue out in the same base direction as the exported video and SRT. Both
 * native burn-in renderers (iOS natural paragraph direction, Android StaticLayout FIRSTSTRONG) and
 * SRT players take the paragraph direction from the first strong letter of the text they are
 * given, which already carries the RLM that burnInPayload / toSrt add.
 */
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { CaptionPreview } from '../CaptionPreview';
import { burnInPayload } from '../burnIn';
import { toSrt } from '../captions';
import { RLM, detectDirection } from '../../teleprompter/textDirection';

type Node = { children: (Node | string)[]; props: Record<string, unknown>; type: unknown };

/** Paragraph direction a first-strong renderer gives the exported text (RLM counts as strong RTL). */
function exportedDirection(exported: string): 'rtl' | 'ltr' {
  return exported.startsWith(RLM) ? 'rtl' : detectDirection(exported);
}

function previewDirection(): unknown {
  const texts = screen.root!.queryAll((n) => typeof n.type === 'string' && StyleSheet.flatten(n.props.style as never)?.writingDirection !== undefined) as unknown as Node[];
  expect(texts.length).toBeGreaterThan(0);
  return StyleSheet.flatten(texts[0]!.props.style as never).writingDirection;
}

describe('CaptionPreview base direction matches the export', () => {
  const cases: [string, 'rtl' | 'ltr'][] = [
    // Hebrew-first, but more Latin letters than Hebrew: no RLM is added, and the first strong
    // letter (Hebrew) makes the burned-in and SRT paragraph right-to-left.
    ['היום נדבר על Apple Vision', 'rtl'],
    // Latin-first, Hebrew majority: the export adds an RLM.
    ['iPhone הוא הטלפון שלי', 'rtl'],
    ['שלום לכולם וברוכים הבאים', 'rtl'],
    ['Hello everyone and welcome', 'ltr'],
    // Latin-first, Latin majority, with a Hebrew word.
    ['Today we talk about שלום', 'ltr'],
  ];

  it.each(cases)('%s', async (text, expected) => {
    const cue = { id: 'c', startMs: 0, endMs: 1000, text };
    const burned = burnInPayload([cue], 'pop', 'lower', false).cues[0]!.text;
    const srt = toSrt([cue]).split('\n')[2]!;
    expect(exportedDirection(burned)).toBe(expected);
    expect(exportedDirection(srt)).toBe(expected);

    await render(<CaptionPreview text={text} styleId="pop" position="lower" frameWidth={360} />);
    expect(previewDirection()).toBe(expected);
  });
});

/**
 * Layout parity with the native burn-in (PromptlyMediaModule.swift captionLayer, Android
 * CaptionOverlay.render): the text wraps at 0.86 x video width, the padding sits outside that
 * width, the font is video width x fontSizeRatio, and the box is centred on positionY.
 */
describe('CaptionPreview layout matches the burn-in', () => {
  const flat = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style as never) as Record<string, unknown>;
  const pct = (v: unknown) => {
    if (typeof v === 'number') return v;
    expect(typeof v).toBe('string');
    expect(String(v)).toMatch(/%$/);
    return parseFloat(String(v)) / 100;
  };

  it.each([360, 180, 1080])('wraps the text at 0.86 x frame width with padding outside (%i)', async (frameWidth) => {
    await render(<CaptionPreview text="Hello everyone and welcome to the show today" styleId="softBox" position="lower" frameWidth={frameWidth} />);
    const fontSize = frameWidth * 0.056;
    const padH = fontSize * 0.45;
    const text = flat('caption-preview-text');
    expect(text.maxWidth).toBeCloseTo(frameWidth * 0.86, 6);
    expect(text.fontSize).toBeCloseTo(fontSize, 6);

    const box = flat('caption-preview-box');
    expect(box.paddingHorizontal).toBeCloseTo(padH, 6);
    // The box must be allowed to grow to the wrap width plus both paddings.
    expect(box.maxWidth).toBeUndefined();

    // The horizontal band the box is centred in fits 0.86W + 2 x padH, inside the frame.
    const anchor = flat('caption-preview-anchor');
    const left = anchor.left as number;
    const right = anchor.right as number;
    expect(typeof left).toBe('number');
    expect(left).toBeCloseTo(right, 6);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(frameWidth - left - right).toBeCloseTo(Math.min(frameWidth, frameWidth * 0.86 + 2 * padH), 6);
    expect(anchor.alignItems).toBe('center');
  });

  it('uses the export font size on a small preview (no larger floor)', async () => {
    await render(<CaptionPreview text="Hello" styleId="clean" position="lower" frameWidth={180} />);
    expect(flat('caption-preview-text').fontSize).toBeCloseTo(180 * 0.052, 6);
  });

  const positions: ['lower' | 'middle' | 'upper', number][] = [['lower', 0.7], ['middle', 0.5], ['upper', 0.22]];
  const texts = ['One line', 'A much longer caption that wraps\nonto a second line here'];

  describe.each(positions)('centres the box on positionY (%s)', (position, y) => {
    it.each(texts)('%s', async (text) => {
      const frameWidth = 360;
      const frameHeight = 640;
      await render(<CaptionPreview text={text} styleId="softBox" position={position} frameWidth={frameWidth} />);
      const anchor = flat('caption-preview-anchor');
      // The box is centred inside the anchor (no fixed offset that ignores the line count) ...
      expect(anchor.justifyContent).toBe('center');
      expect(anchor.transform).toBeUndefined();
      expect(flat('caption-preview-box').transform).toBeUndefined();
      // ... and the anchor's centre line is positionY x frame height.
      const top = pct(anchor.top) * frameHeight;
      const bottom = pct(anchor.bottom) * frameHeight;
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeGreaterThanOrEqual(0);
      expect((top + (frameHeight - bottom)) / 2).toBeCloseTo(y * frameHeight, 6);
    });
  });
});

/**
 * A blank cue (e.g. text collapsed to ' ' by updateCueText) is dropped by Save, burn-in and SRT, so
 * the preview must not draw an empty background pill for it either. Same blank test as
 * burnInPayload / toSrt / hasCaptionText: String.prototype.trim (which also trims NBSP).
 */
describe('CaptionPreview blank cues', () => {
  it.each([' ', '   ', '\u00A0', '\n'])('renders nothing for %j', async (text) => {
    const cue = { id: 'c', startMs: 0, endMs: 1000, text };
    expect(burnInPayload([cue], 'clean', 'lower', false).cues).toHaveLength(0);
    await render(<CaptionPreview text={text} styleId="clean" position="lower" frameWidth={360} />);
    expect(screen.queryByTestId('caption-preview-anchor', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('caption-preview-box', { includeHiddenElements: true })).toBeNull();
  });

  it('still renders a cue with text', async () => {
    await render(<CaptionPreview text="Hi" styleId="clean" position="lower" frameWidth={360} />);
    expect(screen.getByTestId('caption-preview-text', { includeHiddenElements: true })).toHaveTextContent('Hi');
  });
});
