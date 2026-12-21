import { correctWithScript, segmentWords, type TimedWord } from '../captions';
import { templateById } from '../../scripts/templates';

function timed(spoken: string): TimedWord[] {
  let t = 0;
  return spoken.split(' ').map((text) => {
    const word = { text, startMs: t, endMs: t + 300, confidence: 0.9 };
    t += 350;
    return word;
  });
}

const body = (id: string) => templateById('en', id)!.body;
/** Words that end a sentence in the corrected output. */
const sentenceEnds = (words: TimedWord[]) => words.filter((w) => /[.!?]$/.test(w.text)).map((w) => w.text);

describe('script-aware correction with unfilled template blanks', () => {
  it('Quick tip: ad-libbed blank words get no brackets or stray sentence ends', () => {
    // The creator read the template as is and filled each blank aloud, partly with the blank's own words.
    const spoken = timed(
      'stop the common mistake of skipping the warm up do this instead stretch for five minutes ' +
        'here is why it works the reason is simple ' +
        'try it on your next run and tell me how it went',
    );
    const out = correctWithScript(spoken, body('quickTip'));
    const text = out.map((w) => w.text).join(' ');
    expect(text).not.toMatch(/[[\]]/);
    // Script words still take the script's spelling and punctuation.
    expect(text).toContain('Stop');
    expect(text).toContain('works:');
    expect(sentenceEnds(out)).toEqual(['instead.', 'went.']);
    expect(segmentWords(out).map((c) => c.text).join(' ')).not.toMatch(/[[\]]/);
  });

  it('Myth vs. fact: no bracket and no sentence break inside a spoken blank', () => {
    const spoken = timed(
      "you've probably heard that sugar is the myth that never dies " +
        "it sounds right but it isn't " +
        'the truth is the fact that sugar matters less than sleep ' +
        'here is the proof a study from last year ' +
        "so next time someone says that you'll know better",
    );
    const out = correctWithScript(spoken, body('myth'));
    const text = out.map((w) => w.text).join(' ');
    expect(text).not.toMatch(/[[\]]/);
    expect(text).toContain('The truth is the fact that sugar');
    expect(sentenceEnds(out)).toEqual(['right.', "isn't.", 'better.']);
  });

  it('does not attach a mark that follows a blank to the word before it', () => {
    expect(correctWithScript(timed('did you know sugar is fine'), 'Did you know [the fact]? Most people do not.').map((w) => w.text)).toEqual([
      'Did',
      'you',
      'know',
      'sugar',
      'is',
      'fine',
    ]);
  });
});
