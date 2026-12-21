import { correctWithScript, segmentWords, toSrt, type TimedWord } from '../captions';

function timed(list: string[], wordMs = 300, gapMs = 50): TimedWord[] {
  let t = 0;
  return list.map((text) => {
    const word = { text, startMs: t, endMs: t + wordMs, confidence: 0.9 };
    t += wordMs + gapMs;
    return word;
  });
}

const texts = (w: TimedWord[]) => w.map((x) => x.text);

describe('script-aware correction keeps punctuation in every script', () => {
  it('keeps the script’s Spanish opening marks', () => {
    expect(texts(correctWithScript(timed(['¿Cómo', 'estás?', '¡Hola!']), '¿Cómo estás? ¡Hola!'))).toEqual(['¿Cómo', 'estás?', '¡Hola!']);
    // Recognized without the marks: the script supplies them.
    expect(texts(correctWithScript(timed(['como', 'estas', 'hola']), '¿Cómo estás? ¡Hola!'))).toEqual(['¿Cómo', 'estás?', '¡Hola!']);
  });

  it('keeps the recognizer’s opening mark when the script has none there', () => {
    expect(texts(correctWithScript(timed(['¿Cómo', 'estás?']), 'Cómo estás'))).toEqual(['¿Cómo', 'estás?']);
  });

  it('keeps quotes and brackets around script words, balanced', () => {
    expect(texts(correctWithScript(timed(['he', 'said', 'go', 'now']), 'He said «go» (now).'))).toEqual(['He', 'said', '«go»', '(now).']);
  });

  it('keeps Arabic question mark and comma from the script', () => {
    expect(texts(correctWithScript(timed(['كيف', 'حالك', 'أنا', 'بخير']), 'كيف حالك؟ أنا بخير'))).toEqual(['كيف', 'حالك؟', 'أنا', 'بخير']);
    expect(texts(correctWithScript(timed(['نعم', 'شكرا', 'لك']), 'نعم، شكرا لك'))).toEqual(['نعم،', 'شكرا', 'لك']);
  });

  it('keeps the recognizer’s Arabic and CJK punctuation when the script has none there', () => {
    expect(texts(correctWithScript(timed(['كيف', 'حالك؟']), 'كيف حالك'))).toEqual(['كيف', 'حالك؟']);
    expect(texts(correctWithScript(timed(['hello。', 'world']), 'Hello world'))).toEqual(['Hello。', 'world']);
  });

  it('breaks Arabic cues at ؟ and at ، (SRT included)', () => {
    const corrected = correctWithScript(timed(['كيف', 'حالك', 'أنا', 'بخير']), 'كيف حالك؟ أنا بخير');
    const cues = segmentWords(corrected);
    expect(cues.map((c) => c.text)).toEqual(['كيف حالك؟', 'أنا بخير']);
    expect(toSrt(cues)).toContain('حالك؟');
    expect(segmentWords(timed(['نعم،', 'أنا', 'هنا', 'الآن'])).map((c) => c.text)).toEqual(['نعم، أنا هنا الآن']);
    expect(segmentWords(timed(['نعم', 'أنا،', 'هنا', 'الآن'])).map((c) => c.text)).toEqual(['نعم أنا،', 'هنا الآن']);
  });

  it('breaks CJK cues at full-width sentence ends', () => {
    expect(segmentWords(timed(['你好。', '再见'])).map((c) => c.text)).toEqual(['你好。', '再见']);
  });

  it('leaves English correction as it was', () => {
    const fixed = correctWithScript(timed(['right', 'your', 'script', 'before', 'you', 'hit', 'recorded', 'most', 'creator', 'skip', 'it']), 'Write your script before you hit record. Most creators skip it.');
    expect(texts(fixed).join(' ')).toBe('right your script before you hit record. Most creators skip it.');
    expect(texts(correctWithScript(timed(["don't", 'stop', 'well-known']), "Don't stop, well-known"))).toEqual(["Don't", 'stop,', 'well-known']);
    expect(segmentWords(fixed).map((c) => c.text)).toEqual(['right your script before you', 'hit record.', 'Most creators skip it.']);
  });
});
