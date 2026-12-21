import { correctWithScript, segmentWords, type TimedWord } from '../captions';

function timed(list: string[], wordMs = 300, gapMs = 50): TimedWord[] {
  let t = 0;
  return list.map((text) => {
    const word = { text, startMs: t, endMs: t + wordMs, confidence: 0.9 };
    t += wordMs + gapMs;
    return word;
  });
}

const texts = (w: TimedWord[]) => w.map((x) => x.text);
const fix = (spoken: string[], script: string) => texts(correctWithScript(timed(spoken), script));

describe('script-aware correction reads punctuation around reading marks', () => {
  it('keeps the punctuation just outside an *emphasis* mark', () => {
    expect(fix(['say', 'word'], 'Say *word*.')).toEqual(['Say', 'word.']);
    expect(fix(['word'], '*word*.')).toEqual(['word.']);
    expect(fix(['listo'], '¿*Listo*?')).toEqual(['¿Listo?']);
    expect(fix(['he', 'said', 'go'], 'He said "*go*"')).toEqual(['He', 'said', '"go"']);
    expect(fix(['so', 'it', 'begins'], '(*So* it *begins*)')).toEqual(['(So', 'it', 'begins)']);
  });

  it('keeps two words around a pause apart, with their casing', () => {
    expect(fix(['key', 'now'], '*key*//Now')).toEqual(['key', 'Now']);
    expect(fix(['key', 'now'], 'key//Now')).toEqual(['key', 'Now']);
  });

  it('keeps the period after an emphasis mark that follows a pause', () => {
    expect(fix(['now', 'start'], 'Now//*start*.')).toEqual(['Now', 'start.']);
  });

  it('reads an opening quote right after a pause as opening the next word', () => {
    expect(fix(['he', 'said', 'go'], 'He said//"go"')).toEqual(['He', 'said', '"go"']);
  });

  it('keeps an opening mark right after a pause written without spaces', () => {
    expect(fix(['ya', 'vamos'], 'Ya//¡Vamos!')).toEqual(['Ya', '¡Vamos!']);
  });

  it('keeps closing punctuation written right after a pause on the word before it', () => {
    expect(fix(['wait', 'go'], 'Wait//. Go')).toEqual(['Wait.', 'Go']);
    expect(fix(['wait', 'go'], 'Wait//*,* go')).toEqual(['Wait,', 'go']);
  });

  it('never puts a mark character into the caption text', () => {
    const out = fix(['say', 'this', 'now', 'go'], 'Say *this*. // Now *go*!');
    expect(out).toEqual(['Say', 'this.', 'Now', 'go!']);
    expect(out.join(' ')).not.toMatch(/[*/\u0000]/);
  });

  it('leaves a // that is not a pause (inside a URL) as it was', () => {
    // The '.' between the URL's parts is the script's own punctuation; only the '//' must stay unread.
    expect(fix(['visit', 'example', 'com'], 'Visit https://example.com')).toEqual(['Visit', 'example.', 'com']);
    expect(fix(['see', 'http', 'now'], 'See http:// now')).toEqual(['See', 'http:', 'now']);
  });

  it('still splits cues at a sentence end next to a mark', () => {
    const cues = segmentWords(correctWithScript(timed(['say', 'this', 'then', 'go']), 'Say *this*. Then go.'));
    expect(cues.map((c) => c.text)).toEqual(['Say this.', 'Then go.']);
    const afterPause = segmentWords(correctWithScript(timed(['now', 'start', 'then', 'go']), 'Now//*start*. Then go.'));
    expect(afterPause.map((c) => c.text)).toEqual(['Now start.', 'Then go.']);
  });
});
