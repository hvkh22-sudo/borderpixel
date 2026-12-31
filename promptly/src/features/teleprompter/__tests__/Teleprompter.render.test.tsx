/**
 * Render-cost contract of the teleprompter: a Voice Follow highlight update
 * re-renders O(1) script chunks, not the whole script.
 *
 * A memoized chunk that React skips keeps the very same props object on its
 * host text node (the renderer only replaces it in commitUpdate), so comparing
 * props identity before/after an update counts the chunks actually re-rendered.
 */
import { Profiler, createRef } from 'react';
import { StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { DEFAULT_PROMPTER } from '../../../state/settings';
import { VoiceFollowController } from '../../voice-follow/voiceFollowController';
import { Teleprompter, type TeleprompterHandle } from '../Teleprompter';
import { RENDER_CHUNK_MAX_CHARS } from '../scrollModel';

const WORDS = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike'.split(' ');

/** ~10,000 words in paragraphs of 40 words separated by blank lines. */
function makeScript(words = 10000, perPara = 40): string {
  const paras: string[] = [];
  let para: string[] = [];
  for (let i = 0; i < words; i++) {
    para.push(`${WORDS[i % WORDS.length]}${i % 7}`);
    if (para.length === perPara) {
      paras.push(`${para.join(' ')}.`);
      para = [];
    }
  }
  if (para.length) paras.push(para.join(' '));
  return paras.join('\n\n');
}

/** Host <Text> nodes of the script chunks (the ones that report text layout). */
function chunkTexts() {
  return screen.root!.queryAll((n) => typeof n.type === 'string' && typeof n.props.onTextLayout === 'function');
}

function flatStyle(style: unknown): Record<string, unknown> {
  return StyleSheet.flatten(style as never) ?? {};
}

describe('Teleprompter render cost', () => {
  const script = makeScript();
  let commits = 0;
  const ui = (offset: number) => (
    <GestureHandlerRootView>
      <Profiler id="tp" onRender={() => commits++}>
        <Teleprompter script={script} settings={DEFAULT_PROMPTER} mode="voice" playing={false} followCharOffset={offset} highlightCharOffset={offset} />
      </Profiler>
    </GestureHandlerRootView>
  );

  it('renders one chunk per hard line and re-renders O(1) chunks per follow update', async () => {
    const r = await render(ui(0));
    const initial = chunkTexts();
    // 250 paragraphs + 249 blank lines.
    expect(initial).toHaveLength(script.split('\n').length);

    let before = initial.map((t) => t.props);
    let maxChanged = 0;
    // Walk the highlight through the first paragraphs, ~one word at a time,
    // crossing several paragraph boundaries.
    for (let offset = 5; offset < 1200; offset += 7) {
      commits = 0;
      await act(async () => r.rerender(ui(offset)));
      const after = chunkTexts().map((t) => t.props);
      const changed = after.filter((p, i) => p !== before[i]).length;
      maxChanged = Math.max(maxChanged, changed);
      expect(commits).toBe(1);
      before = after;
    }
    // The boundary chunk, plus the previous one when the boundary crosses a line.
    expect(maxChanged).toBeLessThanOrEqual(2);
    expect(maxChanged).toBeGreaterThanOrEqual(1);
  });

  it('splits a 3000-word script without line breaks into render chunks: a follow update re-renders O(1) of them', async () => {
    // One paragraph, sentences of 12 words, no newline anywhere.
    const words = Array.from({ length: 3000 }, (_, i) => `${WORDS[i % WORDS.length]}${i % 7}${i % 12 === 11 ? '.' : ''}`);
    const single = words.join(' ');
    expect(single).not.toContain('\n');
    const one = (offset: number) => (
      <GestureHandlerRootView>
        <Teleprompter script={single} settings={DEFAULT_PROMPTER} mode="voice" playing={false} followCharOffset={offset} highlightCharOffset={offset} />
      </GestureHandlerRootView>
    );
    const r = await render(one(0));
    const texts = () => chunkTexts().map((t) => t.children.flatMap((c) => (typeof c === 'string' ? [c] : c.children)).join(''));
    // Every character is rendered once, in order, in chunks small enough to re-measure cheaply.
    expect(texts().join('')).toBe(single);
    expect(chunkTexts().length).toBeGreaterThan(10);
    for (const t of texts()) expect(t.length).toBeLessThanOrEqual(RENDER_CHUNK_MAX_CHARS);

    let before = chunkTexts().map((t) => t.props);
    let maxChanged = 0;
    let maxChars = 0;
    for (let offset = 3; offset < 6000; offset += 37) {
      await act(async () => r.rerender(one(offset)));
      const nodes = chunkTexts();
      const changed = nodes.filter((n, i) => n.props !== before[i]);
      maxChanged = Math.max(maxChanged, changed.length);
      maxChars = Math.max(maxChars, changed.reduce((n, c) => n + c.children.flatMap((x) => (typeof x === 'string' ? [x] : x.children)).join('').length, 0));
      before = nodes.map((n) => n.props);
    }
    expect(maxChanged).toBeGreaterThanOrEqual(1);
    expect(maxChanged).toBeLessThanOrEqual(2);
    // Text re-measured per word: at most two chunks, not the 20,000-character paragraph.
    expect(maxChars).toBeLessThanOrEqual(2 * RENDER_CHUNK_MAX_CHARS);
  });

  it('dims exactly the spoken text across chunks', async () => {
    const offset = script.indexOf('\n') + 10;
    await render(ui(offset));
    const spoken = screen.root!.queryAll((n) => typeof n.type === 'string' && flatStyle(n.props.style).opacity === 0.4);
    const dimmed = spoken.map((n) => n.children.join('')).join('');
    // First paragraph fully, the blank line's space is not dimmed, then the first 9 chars of paragraph 2.
    const p1 = script.slice(0, script.indexOf('\n'));
    expect(dimmed).toBe(p1 + script.slice(script.indexOf('\n\n') + 2, offset));
  });

  it('maps chunk layouts to the same char → scroll geometry as one text', async () => {
    const short = 'One two three four\n\nFive six';
    const ref = createRef<TeleprompterHandle>();
    await render(
      <GestureHandlerRootView>
        <Teleprompter ref={ref} script={short} settings={DEFAULT_PROMPTER} mode="manual" playing={false} followCharOffset={null} />
      </GestureHandlerRootView>,
    );
    const lh = 40;
    const viewport = screen.root!.queryAll((n) => typeof n.props.onLayout === 'function' && n.props.accessibilityRole === 'text')[0]!;
    await act(async () => viewport.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 500 } } }));
    // Chunk 0 wraps into two lines; chunk 1 is the blank line; chunk 2 one line.
    const reports = [
      { y: 0, lines: [{ text: 'One two ', y: 0, height: lh }, { text: 'three four', y: lh, height: lh }] },
      { y: 2 * lh, lines: [{ text: ' ', y: 0, height: lh }] },
      { y: 3 * lh, lines: [{ text: 'Five six', y: 0, height: lh }] },
    ];
    await act(async () => {
      chunkTexts().forEach((n, i) => {
        n.props.onLayout({ nativeEvent: { layout: { x: 0, y: reports[i]!.y, width: 300, height: reports[i]!.lines.length * lh } } });
        n.props.onTextLayout({ nativeEvent: { lines: reports[i]!.lines } });
      });
      await new Promise((r) => setTimeout(r, 5));
    });
    // Reanimated's Jest build exposes the live animated style as `jestAnimatedStyle`.
    const translateY = () => {
      const n = screen.root!.queryAll((x) => x.props.jestAnimatedStyle != null)[0]!;
      const transform = n.props.jestAnimatedStyle.value.transform as { translateY?: number }[];
      return transform.find((t) => 'translateY' in t)!.translateY!;
    };
    const topPad = 500 * DEFAULT_PROMPTER.readingLine;
    // 'Five' (offset 20) is on line 3 (y 120..160): centre 140 on the reading line.
    await act(async () => {
      ref.current!.jumpToChar(short.indexOf('Five'));
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(translateY()).toBeCloseTo(topPad - 140);
    await act(async () => {
      ref.current!.jumpToChar(short.indexOf('three'));
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(translateY()).toBeCloseTo(topPad - 60);
  });

  it('keeps a line tapped in Voice mode on the reading line after the resync', async () => {
    const short = 'One two three four\n\nFive six';
    const lh = 40;
    const ref = createRef<TeleprompterHandle>();
    const ui = (follow: number) => (
      <GestureHandlerRootView>
        <Teleprompter ref={ref} script={short} settings={DEFAULT_PROMPTER} mode="voice" playing={false} followCharOffset={follow} highlightCharOffset={follow} />
      </GestureHandlerRootView>
    );
    const r = await render(ui(0));
    const viewport = screen.root!.queryAll((n) => typeof n.props.onLayout === 'function' && n.props.accessibilityRole === 'text')[0]!;
    await act(async () => viewport.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 500 } } }));
    const reports = [
      { y: 0, lines: [{ text: 'One two ', y: 0, height: lh }, { text: 'three four', y: lh, height: lh }] },
      { y: 2 * lh, lines: [{ text: ' ', y: 0, height: lh }] },
      { y: 3 * lh, lines: [{ text: 'Five six', y: 0, height: lh }] },
    ];
    await act(async () => {
      chunkTexts().forEach((n, i) => {
        n.props.onLayout({ nativeEvent: { layout: { x: 0, y: reports[i]!.y, width: 300, height: reports[i]!.lines.length * lh } } });
        n.props.onTextLayout({ nativeEvent: { lines: reports[i]!.lines } });
      });
      await new Promise((res) => setTimeout(res, 5));
    });
    const translateY = () => {
      const n = screen.root!.queryAll((x) => x.props.jestAnimatedStyle != null)[0]!;
      const transform = n.props.jestAnimatedStyle.value.transform as { translateY?: number }[];
      return transform.find((t) => 'translateY' in t)!.translateY!;
    };
    const topPad = 500 * DEFAULT_PROMPTER.readingLine;
    // Passive effects flush when act() ends: let animations run in a separate act.
    const settle = () => act(async () => new Promise((res) => setTimeout(res, 800)));
    // The record screen's tap: Voice Follow resyncs (the tapped word is unread), then the prompter jumps.
    const vf = new VoiceFollowController(short);
    const tapped = short.indexOf('Five');
    vf.resyncToChar(tapped, 0);
    const follow = vf.snapshot().charOffset;
    expect(follow).toBeLessThan(tapped); // end of 'four', on the line above
    await act(async () => {
      ref.current!.jumpToChar(tapped);
      r.rerender(ui(follow));
    });
    await settle();
    // 'Five six' (centre 140) stays on the reading line; it used to glide back to 'three four' (60).
    expect(translateY()).toBeCloseTo(topPad - 140);

    // Speech on the tapped line follows normally from there.
    vf.markStarted(0);
    vf.handleResult({ transcript: 'five six', isFinal: false }, 100);
    await act(async () => {
      r.rerender(ui(vf.snapshot().charOffset));
    });
    await settle();
    expect(translateY()).toBeCloseTo(topPad - 140);

    // A later move back to earlier text is followed (the tap no longer pins the view).
    await act(async () => {
      r.rerender(ui(short.indexOf('two') + 3));
    });
    await settle();
    expect(translateY()).toBeCloseTo(topPad - 20);
  });
});

// B87: what a screen reader gets from the prompter on the record screen.
describe('Teleprompter accessibility (B87)', () => {
  const script = 'Hello and welcome.\n\nToday we talk about lights.';
  const ui = (settings = DEFAULT_PROMPTER) => (
    <GestureHandlerRootView>
      <Teleprompter script={script} settings={settings} mode="voice" playing={false} followCharOffset={0} highlightCharOffset={0} />
    </GestureHandlerRootView>
  );
  const viewport = () => screen.root!.queryAll((n) => typeof n.props.onLayout === 'function' && n.props.accessibilityRole === 'text')[0]!;

  it('exposes the whole script as text, labelled with the script itself', async () => {
    await render(ui());
    expect(viewport().props.accessibilityLabel).toBe(script);
    expect(screen.getByLabelText(script).props.accessibilityRole).toBe('text');
    // B86: the script text follows the prompter's own size setting, not the system text size.
    expect(chunkTexts().length).toBeGreaterThan(0);
    for (const c of chunkTexts()) expect(c.props.maxFontSizeMultiplier).toBe(1);
    // It is a reading surface, not a button: taps resync Voice Follow, but there is no extra control to name.
    expect(screen.root!.queryAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'button')).toEqual([]);
  });

  it('keeps the label readable when the text is mirrored or in high contrast', async () => {
    const r = await render(ui({ ...DEFAULT_PROMPTER, mirror: true }));
    expect(viewport().props.accessibilityLabel).toBe(script);
    await act(async () => r.rerender(ui({ ...DEFAULT_PROMPTER, highContrast: true })));
    expect(viewport().props.accessibilityLabel).toBe(script);
  });

  it('the reading guide is decoration: it takes no touches and has no label', async () => {
    await render(ui({ ...DEFAULT_PROMPTER, showReadingGuide: true }));
    await act(async () => viewport().props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 500 } } }));
    const guides = screen.root!.queryAll((n) => typeof n.type === 'string' && n.props.pointerEvents === 'none');
    expect(guides.length).toBeGreaterThan(0);
    for (const g of guides) expect(g.props.accessibilityLabel).toBeUndefined();
  });
});

// The prompter lays the script out in its dominant script's direction, not the first letter's.
describe('Teleprompter script direction', () => {
  const ui = (script: string) => (
    <GestureHandlerRootView>
      <Teleprompter script={script} settings={DEFAULT_PROMPTER} mode="manual" playing={false} followCharOffset={null} highlightCharOffset={0} />
    </GestureHandlerRootView>
  );
  const directions = () => chunkTexts().map((c) => [flatStyle(c.props.style).writingDirection, flatStyle(c.props.style).textAlign]);

  it('lays out a Hebrew script that opens with a Latin title right-to-left, on every line', async () => {
    await render(ui('Camfident: שלום לכולם וברוכים הבאים.\n\nהיום נדבר על תאורה לסרטונים.'));
    expect(directions().length).toBeGreaterThan(1);
    // DEFAULT_PROMPTER aligns to the start of the line: the right edge for an RTL script in an LTR layout.
    for (const d of directions()) expect(d).toEqual(['rtl', 'right']);
  });

  it('keeps a mostly English script that opens with a Hebrew word left-to-right', async () => {
    await render(ui('שלום! Today we are going to talk about lighting.\n\nFirst, the key light.'));
    expect(directions().length).toBeGreaterThan(1);
    for (const d of directions()) expect(d).toEqual(['ltr', 'left']);
  });
});
