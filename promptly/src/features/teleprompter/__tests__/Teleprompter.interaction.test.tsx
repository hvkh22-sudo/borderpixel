/**
 * Teleprompter interaction contract: the imperative handle (restart, nudgeLines, jumpToChar),
 * tap-to-jump, dragging, timed scrolling to the end and the reflow remap after a layout change.
 * Layout is reported by hand (Jest has no native text layout); scrolling is read back from the
 * live animated style.
 */
import { createRef } from 'react';
import { act, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { createGestureController } from 'react-native-gesture-handler/jest-utils';

import { DEFAULT_PROMPTER, type PrompterSettings, type ScrollMode } from '../../../state/settings';
import { Teleprompter, type TeleprompterHandle } from '../Teleprompter';

const mockReducedMotion = { value: false };
type MockFrameInfo = { timestamp: number; timeSincePreviousFrame: number | null; timeSinceFirstFrame: number };
/**
 * The latest frame callback the Teleprompter registered, so a test can run one frame at a chosen
 * moment, and every callback passed per render (a new identity re-registers the callback).
 */
const mockFrame: { cb: ((f: MockFrameInfo) => void) | null; all: ((f: MockFrameInfo) => void)[]; manual: boolean } = {
  cb: null,
  all: [],
  /** Only the test drives frames: Reanimated's own frame loop is not started. */
  manual: false,
};
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return {
    __esModule: true,
    ...actual,
    default: actual.default,
    useReducedMotion: () => mockReducedMotion.value,
    useFrameCallback: (cb: (f: MockFrameInfo) => void, autostart?: boolean) => {
      mockFrame.cb = cb;
      mockFrame.all.push(cb);
      return actual.useFrameCallback(cb, mockFrame.manual ? false : autostart);
    },
  };
});

const SHORT = 'One two three four\n\nFive six';
const LH = 40;
const VIEWPORT = 500;
const TOP_PAD = VIEWPORT * DEFAULT_PROMPTER.readingLine;
/** Chunk 0 wraps into two lines, chunk 1 is the blank line, chunk 2 one line: content 160 high. */
const LAYOUT = (lh = LH) => [
  { y: 0, lines: [{ text: 'One two ', y: 0, height: lh }, { text: 'three four', y: lh, height: lh }] },
  { y: 2 * lh, lines: [{ text: ' ', y: 0, height: lh }] },
  { y: 3 * lh, lines: [{ text: 'Five six', y: 0, height: lh }] },
];

interface Opts {
  script?: string;
  /** Per-chunk layout reported after mount; defaults to LAYOUT() (the chunks of SHORT). */
  layout?: ReturnType<typeof LAYOUT>;
  mode?: ScrollMode;
  playing?: boolean;
  settings?: Partial<PrompterSettings>;
  followCharOffset?: number | null;
  onTapChar?: (c: number) => void;
  onUserScroll?: (c: number | null) => void;
  onEnd?: () => void;
  onRestartFromEnd?: () => void;
}

function chunkTexts() {
  return screen.root!.queryAll((n) => typeof n.type === 'string' && typeof n.props.onTextLayout === 'function');
}

/** Scroll offset in content coordinates (the content is translated by topPad - offset). */
function offset(viewport = VIEWPORT): number {
  const n = screen.root!.queryAll((x) => x.props.jestAnimatedStyle != null)[0]!;
  const transform = n.props.jestAnimatedStyle.value.transform as { translateY?: number }[];
  return viewport * DEFAULT_PROMPTER.readingLine - transform.find((t) => 'translateY' in t)!.translateY!;
}

/** Runs synchronous work (handle calls, gesture events) inside an awaited act scope. */
const run = (fn: () => void) =>
  act(async () => {
    fn();
  });

const settle = (ms = 500) => act(async () => new Promise((res) => setTimeout(res, ms)));

async function reportLayout(layout = LAYOUT()) {
  await act(async () => {
    chunkTexts().forEach((n, i) => {
      n.props.onLayout({ nativeEvent: { layout: { x: 0, y: layout[i]!.y, width: 300, height: layout[i]!.lines.length * LH } } });
      n.props.onTextLayout({ nativeEvent: { lines: layout[i]!.lines } });
    });
    await new Promise((res) => setTimeout(res, 5));
  });
}

async function mount(opts: Opts = {}) {
  const ref = createRef<TeleprompterHandle>();
  const ui = (o: Opts) => (
    <GestureHandlerRootView>
      <Teleprompter
        ref={ref}
        script={o.script ?? SHORT}
        settings={{ ...DEFAULT_PROMPTER, ...o.settings }}
        mode={o.mode ?? 'manual'}
        playing={o.playing ?? false}
        followCharOffset={o.followCharOffset ?? null}
        onTapChar={o.onTapChar}
        onUserScroll={o.onUserScroll}
        onEnd={o.onEnd}
        onRestartFromEnd={o.onRestartFromEnd}
      />
    </GestureHandlerRootView>
  );
  const r = await render(ui(opts));
  const viewport = screen.root!.queryAll((n) => typeof n.props.onLayout === 'function' && n.props.accessibilityRole === 'text')[0]!;
  const resize = (height: number) => act(async () => viewport.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } }));
  await resize(VIEWPORT);
  await reportLayout(opts.layout);
  return { ref, resize, rerender: (o: Opts) => act(async () => r.rerender(ui({ ...opts, ...o }))) };
}

/** Drags the text up by `dy` and lets go without a fling. */
async function drag(dy: number) {
  const pan = createGestureController('teleprompter-pan');
  await run(() => {
    pan.begin({ translationY: 0 });
    pan.activate({ translationY: 0 });
    pan.update({ translationY: -dy });
    pan.end({ translationY: -dy, velocityY: 0 });
  });
  await settle(20);
}

afterEach(() => {
  mockFrame.manual = false;
});

describe('Teleprompter imperative handle', () => {
  it('restart glides back to the top from anywhere', async () => {
    const { ref } = await mount();
    await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
    await settle();
    expect(offset()).toBeCloseTo(140);
    await run(() => ref.current!.restart());
    await settle();
    expect(offset()).toBeCloseTo(0);
  });

  it('nudgeLines moves by whole prompter lines and stays inside the script', async () => {
    const { ref } = await mount();
    const lh = DEFAULT_PROMPTER.fontSize * DEFAULT_PROMPTER.lineHeight;
    await run(() => ref.current!.nudgeLines(2));
    await settle();
    expect(offset()).toBeCloseTo(2 * lh);
    await run(() => ref.current!.nudgeLines(-1));
    await settle();
    expect(offset()).toBeCloseTo(lh);
    await run(() => ref.current!.nudgeLines(100));
    await settle();
    expect(offset()).toBeCloseTo(160); // the content height
    await run(() => ref.current!.nudgeLines(-100));
    await settle();
    expect(offset()).toBeCloseTo(0);
  });

  it('jumpToChar does nothing before the layout is known', async () => {
    const ref = createRef<TeleprompterHandle>();
    await render(
      <GestureHandlerRootView>
        <Teleprompter ref={ref} script={SHORT} settings={DEFAULT_PROMPTER} mode="manual" playing={false} followCharOffset={null} />
      </GestureHandlerRootView>,
    );
    await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
    await settle();
    // No viewport yet either (top padding 0): the content has not moved.
    expect(TOP_PAD - offset()).toBe(0);
  });

  it('jumps instantly with reduced motion', async () => {
    mockReducedMotion.value = true;
    try {
      const { ref } = await mount();
      await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
      await settle(20);
      expect(offset()).toBeCloseTo(140);
    } finally {
      mockReducedMotion.value = false;
    }
  });
});

describe('Teleprompter tap-to-jump', () => {
  it('reports the first character of the tapped line, counting the current scroll', async () => {
    const onTapChar = jest.fn();
    const { ref } = await mount({ onTapChar });
    const tap = createGestureController('teleprompter-tap');
    // The reading line is the top of the first line at offset 0: y = TOP_PAD + 50 is 'three four'.
    await run(() => {
      tap.begin({ x: 10, y: TOP_PAD + 50 });
      tap.activate({ x: 10, y: TOP_PAD + 50 });
      tap.end({ x: 10, y: TOP_PAD + 50 });
    });
    expect(onTapChar).toHaveBeenLastCalledWith(SHORT.indexOf('three'));

    await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
    await settle();
    // Scrolled by 140: a point 10 above the reading line is content y 130, inside 'Five six' (120..160).
    await run(() => {
      tap.begin({ x: 10, y: TOP_PAD - 10 });
      tap.activate({ x: 10, y: TOP_PAD - 10 });
      tap.end({ x: 10, y: TOP_PAD - 10 });
    });
    expect(onTapChar).toHaveBeenLastCalledWith(SHORT.indexOf('Five'));
  });

  it('ignores a tap above the text', async () => {
    const onTapChar = jest.fn();
    await mount({ onTapChar });
    const tap = createGestureController('teleprompter-tap');
    await run(() => {
      tap.begin({ x: 10, y: 5 });
      tap.activate({ x: 10, y: 5 });
      tap.end({ x: 10, y: 5 });
    });
    expect(onTapChar).not.toHaveBeenCalled();
  });

  it('does not throw for a tap without an onTapChar handler', async () => {
    await mount();
    const tap = createGestureController('teleprompter-tap');
    await expect(
      run(() => {
        tap.begin({ x: 10, y: TOP_PAD + 10 });
        tap.activate({ x: 10, y: TOP_PAD + 10 });
        tap.end({ x: 10, y: TOP_PAD + 10 });
      }),
    ).resolves.toBeUndefined();
  });
});

describe('Teleprompter drag', () => {
  it('drags the text with the finger, clamped to the script, and reports the end of the drag', async () => {
    const onUserScroll = jest.fn();
    await mount({ mode: 'timed', onUserScroll });
    const pan = createGestureController('teleprompter-pan');
    await run(() => {
      pan.begin({ translationY: 0 });
      pan.activate({ translationY: 0 });
      pan.update({ translationY: -60 });
    });
    expect(offset()).toBeCloseTo(60);
    await run(() => pan.update({ translationY: -10 }));
    expect(offset()).toBeCloseTo(10);
    await run(() => pan.update({ translationY: 290 }));
    expect(offset()).toBe(0);
    await run(() => pan.update({ translationY: -1000 }));
    expect(offset()).toBeCloseTo(160);
    expect(onUserScroll).not.toHaveBeenCalled();
    await run(() => pan.end({ translationY: -1000, velocityY: 0 }));
    await settle(20);
    expect(onUserScroll).toHaveBeenCalledTimes(1);
    // Timed mode: no fling, the text stays where the finger left it; no Voice Follow position.
    expect(onUserScroll).toHaveBeenCalledWith(null);
    expect(offset()).toBeCloseTo(160);
  });

  it('Timed: a dragged place survives the viewport shrinking and a larger text size', async () => {
    const onUserScroll = jest.fn();
    const { resize, rerender } = await mount({ mode: 'timed', onUserScroll });
    await drag(140);
    expect(onUserScroll).toHaveBeenLastCalledWith(null);
    expect(offset()).toBeCloseTo(140);
    await resize(400);
    await settle();
    expect(offset(400)).toBeCloseTo(140);
    await rerender({ settings: { fontSize: DEFAULT_PROMPTER.fontSize + 8 } });
    await reportLayout(LAYOUT(2 * LH));
    await settle();
    expect(offset(400)).toBeCloseTo(280);
  });
});

describe('Teleprompter drag in Voice Follow', () => {
  // The speaker has read nothing: Voice Follow's position is the top of the script.
  const FIVE = SHORT.indexOf('Five');
  /** What Voice Follow reports after a resync to FIVE: the end of the last word before it. */
  const RESYNCED = SHORT.indexOf('four') + 'four'.length;

  it('reports the line on the reading line when the drag ends', async () => {
    const onUserScroll = jest.fn();
    await mount({ mode: 'voice', followCharOffset: 0, onUserScroll });
    await drag(130); // the reading line is inside 'Five six' (content y 120..160)
    expect(onUserScroll).toHaveBeenCalledTimes(1);
    expect(onUserScroll).toHaveBeenCalledWith(FIVE);
  });

  it('keeps the dragged line when the prompter re-lays out before the take (not back to the top)', async () => {
    const onUserScroll = jest.fn();
    const { resize, rerender } = await mount({ mode: 'voice', followCharOffset: 0, onUserScroll });
    await drag(140);
    expect(onUserScroll).toHaveBeenCalledWith(FIVE);
    // The record screen resyncs Voice Follow to the dragged line.
    await rerender({ followCharOffset: RESYNCED });
    await settle();
    expect(offset()).toBeCloseTo(140);
    // Recording starts: the top bar grows and the prompter gets shorter.
    await resize(400);
    await settle();
    expect(offset(400)).toBeCloseTo(140);
    // A+ before the take: same text, taller lines ('Five six' centre 280).
    await rerender({ followCharOffset: RESYNCED, settings: { fontSize: DEFAULT_PROMPTER.fontSize + 8 } });
    await reportLayout(LAYOUT(2 * LH));
    await settle();
    expect(offset(400)).toBeCloseTo(280);
  });

  it('follows the speaker again once they read past the dragged line', async () => {
    const onUserScroll = jest.fn();
    const { rerender } = await mount({ mode: 'voice', followCharOffset: 0, onUserScroll });
    await drag(140);
    await rerender({ followCharOffset: RESYNCED });
    await settle();
    // The speaker goes back to the first line: the drag no longer holds the view.
    await rerender({ followCharOffset: SHORT.indexOf('two') });
    await settle();
    expect(offset()).toBeCloseTo(20);
  });

  it('flings with decay in manual mode, inside the script', async () => {
    const onUserScroll = jest.fn();
    await mount({ mode: 'manual', onUserScroll });
    const pan = createGestureController('teleprompter-pan');
    await run(() => {
      pan.begin({ translationY: 0 });
      pan.activate({ translationY: 0 });
      pan.update({ translationY: -20 });
      pan.end({ translationY: -20, velocityY: -3000 });
    });
    await settle(1500);
    expect(onUserScroll).toHaveBeenCalledTimes(1);
    expect(offset()).toBeGreaterThan(20);
    expect(offset()).toBeLessThanOrEqual(160);
  });
});

describe('Teleprompter timed mode', () => {
  it('scrolls while playing and reports the end once', async () => {
    const onEnd = jest.fn();
    const { rerender } = await mount({ mode: 'timed', playing: false, onEnd, settings: { wpm: 600 } });
    await settle(100);
    expect(offset()).toBe(0);
    await rerender({ playing: true });
    await settle(2500);
    expect(offset()).toBeCloseTo(160);
    expect(onEnd).toHaveBeenCalledTimes(1);
    await settle(200);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('a script with no words (emoji only) still scrolls and reports the end', async () => {
    // countWords is 0 here: Timed mode times such a script by its whitespace-separated pieces (4).
    const script = '🎉🎉🎉 👋👋\n\n❤️ 👨‍👩‍👧';
    const layout = [
      { y: 0, lines: [{ text: '🎉🎉🎉 👋👋', y: 0, height: LH }] },
      { y: LH, lines: [{ text: ' ', y: 0, height: LH }] },
      { y: 2 * LH, lines: [{ text: '❤️ 👨‍👩‍👧', y: 0, height: LH }] },
    ];
    const onEnd = jest.fn();
    // 120 px of content over 4 pieces at 120 wpm: 60 px/s, the end after about 2 s.
    const { rerender } = await mount({ script, layout, mode: 'timed', playing: false, onEnd, settings: { wpm: 120 } });
    await rerender({ playing: true });
    await settle(500);
    expect(offset()).toBeGreaterThan(0);
    await settle(2000);
    expect(offset()).toBeCloseTo(120);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('Play at the end of the script starts over from the top and keeps playing', async () => {
    const onEnd = jest.fn();
    const onRestartFromEnd = jest.fn();
    const { rerender } = await mount({ mode: 'timed', playing: true, onEnd, onRestartFromEnd, settings: { wpm: 600 } });
    await settle(2500);
    expect(offset()).toBeCloseTo(160);
    expect(onEnd).toHaveBeenCalledTimes(1);
    // The parent stops playing at the end (record screen onEnd), then Play (button, key or take start).
    await rerender({ playing: false });
    await rerender({ playing: true });
    expect(onRestartFromEnd).toHaveBeenCalledTimes(1);
    // The first frames must not report the end again: the prompter glides to the top and scrolls on.
    await settle(350);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(offset()).toBeLessThan(80);
    await settle(200);
    expect(offset()).toBeGreaterThan(0);
    expect(offset()).toBeLessThan(160);
    expect(onEnd).toHaveBeenCalledTimes(1);
    // It reaches the end again and says so once.
    await settle(2000);
    expect(offset()).toBeCloseTo(160);
    expect(onEnd).toHaveBeenCalledTimes(2);
    expect(onRestartFromEnd).toHaveBeenCalledTimes(1);
  }, 10_000);

  it('Play away from the end, or the end outside Timed mode, does not restart', async () => {
    const onRestartFromEnd = jest.fn();
    const { ref, rerender } = await mount({ mode: 'timed', playing: false, onRestartFromEnd, settings: { wpm: 60 } });
    await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
    await settle();
    await rerender({ playing: true });
    await rerender({ playing: false });
    expect(onRestartFromEnd).not.toHaveBeenCalled();
    expect(offset()).toBeGreaterThan(130);
    // Manual mode at the end: playing is ignored and nothing moves.
    await run(() => ref.current!.nudgeLines(100));
    await settle();
    await rerender({ mode: 'manual', playing: true });
    await settle(400);
    expect(onRestartFromEnd).not.toHaveBeenCalled();
    expect(offset()).toBeCloseTo(160);
  });

  it('keeps one frame callback across re-renders, so the scroll speed is not re-timed each render', async () => {
    // The record screen re-renders several times a second during a take (elapsed timer,
    // progress). A new callback identity makes Reanimated unregister and re-register it, and
    // the re-registered callback's first frame has no previous-frame time.
    const { rerender } = await mount({ mode: 'timed', playing: true, onEnd: () => {}, settings: { wpm: 60 } });
    const first = mockFrame.cb;
    mockFrame.all.length = 0;
    await rerender({ onEnd: () => {} });
    await rerender({ onEnd: () => {}, onUserScroll: () => {} });
    await rerender({ playing: false });
    await rerender({ playing: true });
    expect(mockFrame.all.length).toBeGreaterThan(0);
    expect(mockFrame.all.every((cb) => cb === first)).toBe(true);
  });

  it('times each frame from frame timestamps, not a guessed 16 ms', async () => {
    mockFrame.manual = true;
    const { rerender } = await mount({ mode: 'timed', playing: false, settings: { wpm: 60 } });
    // Paused: frames still arrive but do not move the prompter or start the clock.
    await act(async () => {
      mockFrame.cb!({ timestamp: 1e9, timeSincePreviousFrame: null, timeSinceFirstFrame: 0 });
    });
    await settle(20);
    expect(offset()).toBe(0);
    await rerender({ playing: true });
    await settle(20);
    const start = offset();
    // 160 px of content, 6 words at 60 WPM: 160 px in 6 s.
    const pps = 160 / 6;
    await act(async () => {
      // First frame after play integrates nothing, however long the pause was and even though
      // Reanimated reports no previous-frame time (null used to mean 16 ms).
      mockFrame.cb!({ timestamp: 2e9, timeSincePreviousFrame: null, timeSinceFirstFrame: 0 });
    });
    await settle(20);
    expect(offset()).toBeCloseTo(start, 3);
    await act(async () => {
      // A 120 Hz frame: 8 ms of scroll. timeSincePreviousFrame disagrees on purpose.
      mockFrame.cb!({ timestamp: 2e9 + 8, timeSincePreviousFrame: 16, timeSinceFirstFrame: 8 });
    });
    await settle(20);
    expect(offset() - start).toBeCloseTo((pps * 8) / 1000, 3);
  });
});

describe('Teleprompter reflow', () => {
  it('stays on the same text when the lines get taller (font size or rotation)', async () => {
    const { ref } = await mount();
    await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
    await settle();
    expect(offset()).toBeCloseTo(140);
    // Same text, every line twice as tall: 'Five six' is now 240..320, its centre 280.
    await reportLayout(LAYOUT(2 * LH));
    expect(offset()).toBeCloseTo(280);
  });

  it('does not move the view on a layout report that changes nothing', async () => {
    const { ref } = await mount();
    await run(() => ref.current!.nudgeLines(1));
    await settle();
    const before = offset();
    await reportLayout();
    expect(offset()).toBeCloseTo(before);
  });

  it('does not jump back and end a Timed take when the text reflows taller mid-play', async () => {
    const onEnd = jest.fn();
    const { ref, rerender } = await mount({ mode: 'timed', playing: false, onEnd, settings: { wpm: 60 } });
    await run(() => ref.current!.jumpToChar(SHORT.indexOf('Five')));
    await settle();
    expect(offset()).toBeCloseTo(140);
    await rerender({ playing: true });
    // Rotation / A+: every line twice as tall. A frame runs right after the index rebuild remaps
    // the offset, before React re-renders with the new content height.
    await act(async () => {
      chunkTexts().forEach((n, i) => {
        const l = LAYOUT(2 * LH)[i]!;
        n.props.onLayout({ nativeEvent: { layout: { x: 0, y: l.y, width: 300, height: l.lines.length * 2 * LH } } });
        n.props.onTextLayout({ nativeEvent: { lines: l.lines } });
      });
      await new Promise((res) => setTimeout(res, 5));
      mockFrame.cb!({ timestamp: performance.now(), timeSincePreviousFrame: 16, timeSinceFirstFrame: 0 });
    });
    expect(onEnd).not.toHaveBeenCalled();
    // Still on 'Five six' in the taller layout (centre 280), not thrown back to the old end (160).
    expect(offset()).toBeGreaterThan(270);
    expect(offset()).toBeLessThan(320);
  });
});
