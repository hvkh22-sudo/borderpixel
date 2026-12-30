/* B113: readable SRT file names, caption text for a post description, take sizes. */
import fc from 'fast-check';

import { captionPlainText, sizeParts, srtFileName, totalBytes } from '../takeFiles';

describe('srtFileName', () => {
  const at = new Date(2026, 11, 14, 9, 5).getTime();

  it('names the file after the script and the take time', () => {
    expect(srtFileName('Product launch', at)).toBe('Product-launch_2026-12-14_0905.srt');
  });

  it('keeps Hebrew, Arabic and accented letters, drops characters file systems refuse', () => {
    expect(srtFileName('שלום עולם', at)).toBe('שלום-עולם_2026-12-14_0905.srt');
    expect(srtFileName('مرحبا', at)).toBe('مرحبا_2026-12-14_0905.srt');
    expect(srtFileName('Café: "a/b"\\c?*<>|', at)).toBe('Café-a-b-c_2026-12-14_0905.srt');
  });

  it('falls back to "captions" without a usable title', () => {
    expect(srtFileName(null, at)).toBe('captions_2026-12-14_0905.srt');
    expect(srtFileName('  ?? // ', at)).toBe('captions_2026-12-14_0905.srt');
  });

  it('caps the title part at 40 characters without splitting a character', () => {
    const name = srtFileName('😀'.repeat(60), at);
    // An emoji is not a letter or digit, so it is dropped; a long word is cut.
    expect(name).toBe('captions_2026-12-14_0905.srt');
    const long = srtFileName('א'.repeat(60), at);
    expect(long).toBe(`${'א'.repeat(40)}_2026-12-14_0905.srt`);
  });

  it('is always a single safe file name', () => {
    fc.assert(
      fc.property(fc.option(fc.string({ unit: 'grapheme', maxLength: 80 })), fc.integer({ min: 0, max: 4_102_444_800_000 }), (title, ms) => {
        const n = srtFileName(title, ms);
        expect(n).toMatch(/_\d{4}-\d{2}-\d{2}_\d{4}\.srt$/);
        expect(n).not.toMatch(/[/\\:*?"<>|\s]/);
        expect(n.startsWith('-')).toBe(false);
      }),
    );
  });
});

describe('captionPlainText', () => {
  it('joins cue texts into one paragraph, line breaks and extra spaces collapsed', () => {
    expect(
      captionPlainText([
        { id: 'a', startMs: 0, endMs: 1, text: 'Hello\nthere' },
        { id: 'b', startMs: 1, endMs: 2, text: '   ' },
        { id: 'c', startMs: 2, endMs: 3, text: ' שלום  לכולם ' },
      ]),
    ).toBe('Hello there שלום לכולם');
    expect(captionPlainText([])).toBe('');
  });

  const cues = (...texts: string[]) => texts.map((text, i) => ({ id: `c${i}`, startMs: i, endMs: i + 1, text }));

  it('marks a Hebrew or Arabic text that starts with a Latin word as right-to-left', () => {
    expect(captionPlainText(cues('iPhone החדש', 'הגיע לחנויות'))).toBe('\u200FiPhone החדש הגיע לחנויות');
    expect(captionPlainText(cues('iPhone الجديد', 'وصل اليوم'))).toBe('\u200FiPhone الجديد وصل اليوم');
    // An English text that quotes a Hebrew word stays as it is.
    expect(captionPlainText(cues('The word שלום', 'means peace'))).toBe('The word שלום means peace');
  });

  it('puts no space between two Chinese cues', () => {
    expect(captionPlainText(cues('我们今天讲', '这个问题'))).toBe('我们今天讲这个问题');
    expect(captionPlainText(cues(' 我们今天讲。 ', '这个问题'))).toBe('我们今天讲。这个问题');
  });

  it('puts no space between two Japanese cues', () => {
    expect(captionPlainText(cues('今日はいい', 'てんきですね'))).toBe('今日はいいてんきですね');
    expect(captionPlainText(cues('カメラの', 'まえで話す'))).toBe('カメラのまえで話す');
  });

  it('keeps a space between Latin or Hebrew cues', () => {
    expect(captionPlainText(cues('Hello there', 'everyone'))).toBe('Hello there everyone');
    expect(captionPlainText(cues('שלום', 'לכולם'))).toBe('שלום לכולם');
  });

  it('keeps a space where Latin meets CJK, as the cue merge does', () => {
    expect(captionPlainText(cues('We use', 'React 框架'))).toBe('We use React 框架');
    expect(captionPlainText(cues('我们用', 'React'))).toBe('我们用 React');
    expect(captionPlainText(cues('React', '框架很好'))).toBe('React 框架很好');
    expect(captionPlainText(cues('我们', '', '今天'))).toBe('我们今天');
  });
});

describe('sizeParts / totalBytes', () => {
  it('picks a readable unit', () => {
    expect(sizeParts(0)).toEqual({ n: 0, unit: 'kb' });
    expect(sizeParts(512)).toEqual({ n: 1, unit: 'kb' });
    expect(sizeParts(300 * 1024)).toEqual({ n: 300, unit: 'kb' });
    expect(sizeParts(5.25 * 1024 * 1024)).toEqual({ n: 5.3, unit: 'mb' });
    expect(sizeParts(2.04 * 1024 ** 3)).toEqual({ n: 2, unit: 'gb' });
  });

  it('promotes a value that rounds up to 1024 to the next unit', () => {
    expect(sizeParts(1024 * 1024 - 1)).toEqual({ n: 1, unit: 'mb' });
    expect(sizeParts(1024 * 1024 - 400)).toEqual({ n: 1, unit: 'mb' });
    expect(sizeParts(1024 ** 3 - 1)).toEqual({ n: 1, unit: 'gb' });
    expect(sizeParts(1023.96 * 1024 * 1024)).toEqual({ n: 1, unit: 'gb' });
    // Still below the boundary after rounding: stays in its unit.
    expect(sizeParts(1023 * 1024)).toEqual({ n: 1023, unit: 'kb' });
    expect(sizeParts(1023.9 * 1024 * 1024)).toEqual({ n: 1023.9, unit: 'mb' });
  });

  it('never shows 1024 or more of a unit below GB', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: 0, max: 4 * 1024 ** 3 }),
          // Just below each boundary, where rounding reaches 1024.
          fc.integer({ min: 1024 ** 2 - 1024, max: 1024 ** 2 }),
          fc.integer({ min: 1024 ** 3 - 1024 ** 2, max: 1024 ** 3 }),
        ),
        (b) => {
          const { n, unit } = sizeParts(b);
          return unit === 'gb' || n < 1024;
        },
      ),
    );
  });

  it('treats unreadable sizes as 0', () => {
    expect(sizeParts(Number.NaN)).toEqual({ n: 0, unit: 'kb' });
    expect(sizeParts(-5)).toEqual({ n: 0, unit: 'kb' });
    expect(totalBytes([1, 2, Number.NaN, -3, 4])).toBe(7);
  });
});
