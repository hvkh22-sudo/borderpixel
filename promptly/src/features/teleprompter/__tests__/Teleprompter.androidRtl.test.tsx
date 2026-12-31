/**
 * Android ignores `writingDirection` and takes each line's base direction from its first strong
 * letter, so a Latin-first line of a right-to-left script ("iPhone ..." in a Hebrew script) gets a
 * leading RLM there. The mark is not script text: offsets, dimming and scroll geometry stay as on iOS.
 */
import { createRef } from 'react';
import { Platform } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { DEFAULT_PROMPTER } from '../../../state/settings';
import { CaptionPreview } from '../../captions/CaptionPreview';
import { Teleprompter, type TeleprompterHandle } from '../Teleprompter';
import { chunkHasRlm, stripChunkRlm } from '../ScriptChunk';
import { RLM, lineNeedsRlm, textNeedsRlm } from '../textDirection';

type Node = { children: (Node | string)[]; props: Record<string, unknown>; type: unknown };

function chunkTexts(): Node[] {
  return screen.root!.queryAll((n) => typeof n.type === 'string' && typeof n.props.onTextLayout === 'function') as unknown as Node[];
}

function textOf(n: Node | string): string {
  return typeof n === 'string' ? n : n.children.map(textOf).join('');
}

const original = Platform.OS;
function setOS(os: 'ios' | 'android') {
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
}
afterEach(() => setOS(original as 'ios' | 'android'));

const HEBREW = 'iPhone הוא הטלפון שלי\n\nשלום לכולם וברוכים הבאים\n2024';

const ui = (script: string, ref?: React.Ref<TeleprompterHandle>, highlight?: number) => (
  <GestureHandlerRootView>
    <Teleprompter ref={ref} script={script} settings={DEFAULT_PROMPTER} mode="manual" playing={false} followCharOffset={null} highlightCharOffset={highlight} />
  </GestureHandlerRootView>
);

describe('lineNeedsRlm', () => {
  it('only Latin-first lines of a right-to-left script', () => {
    expect(lineNeedsRlm('iPhone הוא שלי', 'rtl')).toBe(true);
    expect(lineNeedsRlm('  "Camfident" שלום', 'rtl')).toBe(true);
    expect(lineNeedsRlm('שלום iPhone', 'rtl')).toBe(false);
    expect(lineNeedsRlm('2024!', 'rtl')).toBe(false);
    expect(lineNeedsRlm('', 'rtl')).toBe(false);
    expect(lineNeedsRlm('iPhone is mine', 'ltr')).toBe(false);
  });
});

describe('stripChunkRlm', () => {
  const lines = [{ text: `${RLM}iPhone הוא `, y: 0 }, { text: 'שלי', y: 40 }];
  it('drops the added mark from the first line only, and only when it was added', () => {
    expect(stripChunkRlm(lines, true).map((l) => l.text)).toEqual(['iPhone הוא ', 'שלי']);
    expect(stripChunkRlm(lines, false)).toBe(lines);
    expect(stripChunkRlm([{ text: 'iPhone' }], true).map((l) => l.text)).toEqual(['iPhone']);
    expect(stripChunkRlm([], true)).toEqual([]);
  });
  it('chunkHasRlm follows the platform switch', () => {
    expect(chunkHasRlm('iPhone הוא', true)).toBe(true);
    expect(chunkHasRlm('iPhone הוא', false)).toBe(false);
    expect(chunkHasRlm('שלום', true)).toBe(false);
  });
});

describe('Teleprompter on Android, right-to-left script', () => {
  it('prefixes an RLM to the Latin-first line only', async () => {
    setOS('android');
    await render(ui(HEBREW));
    const texts = chunkTexts().map(textOf);
    expect(texts[0]).toBe(`${RLM}iPhone הוא הטלפון שלי`);
    expect(texts.slice(1).some((t) => t.includes(RLM))).toBe(false);
  });

  it('adds nothing on iOS, where writingDirection sets the base direction', async () => {
    setOS('ios');
    await render(ui(HEBREW));
    expect(chunkTexts().map(textOf).some((t) => t.includes(RLM))).toBe(false);
  });

  it('adds nothing to a left-to-right script', async () => {
    setOS('android');
    await render(ui('iPhone is mine\n\nשלום everyone, today we talk about light'));
    expect(chunkTexts().map(textOf).some((t) => t.includes(RLM))).toBe(false);
  });

  it('keeps the dimmed text exactly the spoken script text', async () => {
    setOS('android');
    const offset = HEBREW.indexOf('הטלפון');
    await render(ui(HEBREW, undefined, offset));
    const first = chunkTexts()[0]!;
    const dimmed = first.children.filter((c): c is Node => typeof c !== 'string').map(textOf).join('');
    expect(dimmed).toBe(HEBREW.slice(0, offset));
  });

  it('maps scroll geometry by script offsets, not counting the mark in the reported line', async () => {
    setOS('android');
    const script = 'iPhone הוא הטלפון שלי';
    const ref = createRef<TeleprompterHandle>();
    await render(ui(script, ref));
    const lh = 40;
    const viewport = screen.root!.queryAll((n) => typeof n.props.onLayout === 'function' && n.props.accessibilityRole === 'text')[0]!;
    await act(async () => viewport.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 500 } } }));
    // Android reports the RLM as part of the first line: 'iPhone הוא ' is 11 script chars + the mark.
    const lines = [
      { text: `${RLM}iPhone הוא `, y: 0, height: lh },
      { text: 'הטלפון שלי', y: lh, height: lh },
    ];
    await act(async () => {
      const n = chunkTexts()[0]!;
      (n.props.onLayout as (e: unknown) => void)({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 2 * lh } } });
      (n.props.onTextLayout as (e: unknown) => void)({ nativeEvent: { lines } });
      await new Promise((r) => setTimeout(r, 5));
    });
    const translateY = () => {
      const n = screen.root!.queryAll((x) => x.props.jestAnimatedStyle != null)[0]!;
      const transform = n.props.jestAnimatedStyle.value.transform as { translateY?: number }[];
      return transform.find((t) => 'translateY' in t)!.translateY!;
    };
    const topPad = 500 * DEFAULT_PROMPTER.readingLine;
    // 'הטלפון' starts the second line (offset 11): its centre (60) goes on the reading line.
    await act(async () => {
      ref.current!.jumpToChar(script.indexOf('הטלפון'));
      await new Promise((r) => setTimeout(r, 400));
    });
    expect(translateY()).toBeCloseTo(topPad - 60);
  });
});

describe('Teleprompter on Android: render cost with marked lines', () => {
  it('still re-renders O(1) chunks per follow update', async () => {
    setOS('android');
    // Mostly Hebrew; every fourth paragraph opens with a Latin word, so many chunks carry the mark.
    const paras = Array.from({ length: 120 }, (_, i) => (i % 4 === 0 ? 'iPhone ' : '') + 'שלום לכולם וברוכים הבאים היום נדבר על תאורה.');
    const script = paras.join('\n\n');
    const view = (offset: number) => ui(script, undefined, offset);
    const r = await render(view(0));
    let before = chunkTexts().map((t) => t.props);
    expect(chunkTexts().map(textOf).filter((t) => t.startsWith(RLM))).toHaveLength(30);
    let maxChanged = 0;
    for (let offset = 3; offset < 900; offset += 7) {
      await act(async () => r.rerender(view(offset)));
      const after = chunkTexts().map((t) => t.props);
      maxChanged = Math.max(maxChanged, after.filter((p, i) => p !== before[i]).length);
      before = after;
    }
    expect(maxChanged).toBeLessThanOrEqual(2);
    expect(maxChanged).toBeGreaterThanOrEqual(1);
  });
});

describe('CaptionPreview right-to-left mark', () => {
  it('textNeedsRlm uses the cue\'s own majority', () => {
    expect(textNeedsRlm('iPhone הוא הטלפון שלי')).toBe(true);
    expect(textNeedsRlm('iPhone is my phone')).toBe(false);
    expect(textNeedsRlm('שלום iPhone')).toBe(false);
  });

  it('prefixes a Latin-first Hebrew cue as the burn-in and SRT do, keeping word highlight indices', async () => {
    await render(<CaptionPreview text="iPhone הוא הטלפון שלי" styleId="pop" position="lower" frameWidth={360} activeWord={1} />);
    expect(screen.getByTestId('caption-active-word', { includeHiddenElements: true }).props.children).toBe('הוא ');
    const root = screen.root as unknown as Node;
    expect(textOf(root).startsWith(RLM)).toBe(true);
  });

  it('adds nothing to an English cue or a Hebrew-first cue', async () => {
    const r = await render(<CaptionPreview text="iPhone is my phone" styleId="pop" position="lower" frameWidth={360} />);
    expect(textOf(screen.root as unknown as Node)).not.toContain(RLM);
    await r.unmount();
    await render(<CaptionPreview text="שלום iPhone" styleId="pop" position="lower" frameWidth={360} />);
    expect(textOf(screen.root as unknown as Node)).not.toContain(RLM);
  });
});
