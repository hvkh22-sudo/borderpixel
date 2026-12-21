import { correctWithScript, segmentWords, toSrt, wrapCueLines, type TimedWord } from '../captions';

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

describe('script-aware correction keeps French spaced punctuation', () => {
  const NBSP = '\u00A0';
  const NNBSP = '\u202F';

  it('attaches ? ! : ; written after a normal space, with no space (the word stays one token)', () => {
    expect(texts(correctWithScript(timed(['vous', 'êtes', 'prêts', 'allons-y']), 'Vous êtes prêts ? Allons-y !'))).toEqual(['Vous', 'êtes', 'prêts?', 'Allons-y!']);
    expect(texts(correctWithScript(timed(['une', 'règle', 'parler', 'écouter']), 'Une règle : parler ; écouter.'))).toEqual(['Une', 'règle:', 'parler;', 'écouter.']);
  });

  it('keeps the script’s no-break spaces (NBSP, NNBSP) before the marks', () => {
    expect(texts(correctWithScript(timed(['vous', 'êtes', 'prêts', 'allons-y']), `Vous êtes prêts${NNBSP}? Allons-y${NNBSP}!`))).toEqual(['Vous', 'êtes', `prêts${NNBSP}?`, `Allons-y${NNBSP}!`]);
    expect(texts(correctWithScript(timed(['une', 'règle', 'parler', 'écouter']), `Une règle${NBSP}: parler${NBSP}; écouter.`))).toEqual(['Une', `règle${NBSP}:`, `parler${NBSP};`, 'écouter.']);
  });

  it('keeps spaced guillemets on both sides of the word', () => {
    expect(texts(correctWithScript(timed(['bonjour', 'dit-il']), '« Bonjour » dit-il.'))).toEqual(['«Bonjour»', 'dit-il.']);
    expect(texts(correctWithScript(timed(['bonjour', 'dit-il']), `«${NBSP}Bonjour${NBSP}» dit-il.`))).toEqual([`«${NBSP}Bonjour${NBSP}»`, 'dit-il.']);
    expect(texts(correctWithScript(timed(['allons-y', 'dit-elle']), `«${NBSP}Allons-y${NNBSP}!${NBSP}» dit-elle.`))).toEqual([`«${NBSP}Allons-y${NNBSP}!${NBSP}»`, 'dit-elle.']);
  });

  it('does not take the next word’s opening quote as a closing mark', () => {
    expect(texts(correctWithScript(timed(['er', 'sagte', 'hallo']), 'Er sagte »Hallo«.'))[1]).toBe('sagte');
    expect(texts(correctWithScript(timed(['he', 'said', 'go', 'now']), 'He said "go" now'))).toEqual(['He', 'said', '"go"', 'now']);
  });

  it('breaks French cues at the spaced sentence end and keeps word timing', () => {
    const cues = segmentWords(correctWithScript(timed(['vous', 'êtes', 'prêts', 'allons-y', 'mes', 'amis']), `Vous êtes prêts${NNBSP}? Allons-y, mes amis.`));
    expect(cues.map((c) => c.text)).toEqual([`Vous êtes prêts${NNBSP}?`, 'Allons-y, mes amis.']);
    expect(cues[0]!.words!.map((w) => w.text)).toEqual(['Vous', 'êtes', `prêts${NNBSP}?`]);
    const plain = segmentWords(correctWithScript(timed(['vous', 'êtes', 'prêts', 'allons-y']), 'Vous êtes prêts ? Allons-y !'));
    expect(plain.map((c) => c.text)).toEqual(['Vous êtes prêts?', 'Allons-y!']);
    expect(segmentWords(timed([`«${NBSP}Allons-y${NNBSP}!${NBSP}»`, 'dit-elle'])).map((c) => c.text)).toEqual([`«${NBSP}Allons-y${NNBSP}!${NBSP}»`, 'dit-elle']);
    expect(segmentWords(timed([`règle${NBSP}:`, 'parler', 'écouter'])).map((c) => c.text)).toEqual([`règle${NBSP}: parler écouter`]);
    expect(segmentWords(timed(['une', `règle${NBSP};`, 'parler'])).map((c) => c.text)).toEqual([`une règle${NBSP};`, 'parler']);
  });

  it('never wraps a line at a no-break space', () => {
    expect(wrapCueLines(`Vous êtes prêts${NNBSP}?`, 15)).toEqual(['Vous êtes', `prêts${NNBSP}?`]);
  });
});
