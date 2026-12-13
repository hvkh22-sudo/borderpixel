const { conflicts, flagOn, htmlText, CLAIMS } = require('../storeClaims');

describe('store claims versus build flags', () => {
  const texts = { 'a.txt': 'Export the video with captions burned in.', 'b.txt': 'ייצוא עם כתוביות צרובות', 'c.txt': 'Scroll at your pace.' };

  it('reads flag defaults like the app does', () => {
    expect(flagOn(CLAIMS.burnIn, {})).toBe(false);
    expect(flagOn(CLAIMS.burnIn, { EXPO_PUBLIC_FLAG_BURN_IN: 'on' })).toBe(true);
    expect(flagOn(CLAIMS.captions, {})).toBe(true);
    expect(flagOn(CLAIMS.captions, { EXPO_PUBLIC_FLAG_CAPTIONS: 'off' })).toBe(false);
  });

  it('flags burn-in promised in English and Hebrew when the build has it off', () => {
    expect(conflicts({}, texts)).toEqual([
      { flag: 'burnIn', file: 'a.txt' },
      { flag: 'burnIn', file: 'b.txt' },
    ]);
    expect(conflicts({ EXPO_PUBLIC_FLAG_BURN_IN: 'on' }, texts)).toEqual([]);
  });

  it('treats a feature switched off outside the build (AI) as a conflict wherever promised', () => {
    expect(conflicts({}, { 'd.txt': 'AI writes your script' }, ['aiStudio'])).toEqual([{ flag: 'aiStudio', file: 'd.txt' }]);
    expect(conflicts({}, { 'd.txt': 'Said with a smile' }, ['aiStudio'])).toEqual([]);
  });

  it('catches "burn them in" phrasing', () => {
    expect(conflicts({}, { 'e.txt': 'Edit them, then burn them in or export an SRT file.' })).toEqual([{ flag: 'burnIn', file: 'e.txt' }]);
  });

  it('reads only the visible text of a web page', () => {
    const html = '<style>.ai{}</style><!-- AI note --><h3>AI&nbsp;Script&nbsp;Studio</h3><script>var AI=1</script><p>Plain</p>';
    expect(htmlText(html).trim()).toBe('AI Script Studio Plain');
    expect(conflicts({}, { 'p.html': htmlText('<p class="AI">Voice Follow</p><!-- AI -->') }, ['aiStudio'])).toEqual([]);
  });
});

// Launch build review 2026-12-13.
describe('store claims that no build backs', () => {
  const { shotTexts } = require('../storeClaims');
  it('flags "advanced display and recording options" as a Pro benefit in every build', () => {
    const t = { 'en.txt': 'Pro unlocks unlimited Voice Follow and advanced display and recording options.', 'he.txt': 'Pro פותח מעקב קולי ואפשרויות תצוגה והקלטה מתקדמות.' };
    expect(conflicts({ EXPO_PUBLIC_FLAG_BURN_IN: 'on' }, t)).toEqual([
      { flag: 'proAdvancedOptions', file: 'en.txt' },
      { flag: 'proAdvancedOptions', file: 'he.txt' },
    ]);
  });
  it('treats captions exported "as video" as a burn-in promise', () => {
    expect(conflicts({}, { 's.txt': 'Edit, style and export them as video or SRT.', 'h.txt': 'מייצאים כסרטון או כקובץ SRT' })).toEqual([
      { flag: 'burnIn', file: 's.txt' },
      { flag: 'burnIn', file: 'h.txt' },
    ]);
  });
  it('reads the copy of the launch screenshot manifests, not their notes', () => {
    const texts = shotTexts();
    expect(Object.keys(texts).sort()).toEqual(['scripts/store-screenshots/manifest-simulator.json', 'scripts/store-screenshots/manifest.json']);
    expect(conflicts({}, texts, ['aiStudio'])).toEqual([]);
  });
});

// B28: the claim words in es, pt, fr, de and ar, the review and TestFlight notes, the localized drafts,
// and trademarks / "AI" in the fields Apple's guideline 2.3.7 covers.
describe('store claims in seven languages', () => {
  const SAMPLES = {
    burnIn: {
      es: 'Exporta el video con los subtítulos incrustados.',
      pt: 'Exporte o vídeo com as legendas embutidas.',
      fr: 'Exportez la vidéo avec les sous-titres incrustés.',
      de: 'Exportiere das Video mit eingebrannten Untertiteln.',
      ar: 'تصدير الفيديو مع تسميات توضيحية محروقة فيه.',
    },
    // The verbs and nouns the app's own dictionaries use (es/pt/fr/de/ar.ts), not only participles.
    burnInAppTerms: {
      es: 'Incrustar subtítulos en el video',
      esNoun: 'La incrustación conserva el audio.',
      pt: 'Embutir legendas no vídeo',
      fr: 'Sous-titre incrusté dans la vidéo',
      frNoun: 'L’incrustation conserve le son',
      de: 'Untertitel ins Video einbrennen',
      ar: 'طبع التسميات التوضيحية على الفيديو',
      arVerb: 'يطبع التسميات التوضيحية',
    },
    voiceFollow: { es: 'Seguimiento de voz', pt: 'Rolagem por voz', fr: 'le Suivi vocal', de: 'Stimm-Tracking', ar: 'المتابعة الصوتية' },
    captions: { es: 'Subtítulos', pt: 'Legendas', fr: 'Sous-titres', de: 'Untertitel', ar: 'التسميات التوضيحية' },
    aiStudio: {
      es: 'Escribe tu guion con IA',
      pt: 'Roteiros com inteligência artificial',
      fr: 'Votre script écrit par l’IA',
      de: 'Skripte mit KI schreiben',
      ar: 'كتابة النص بالذكاء الاصطناعي',
    },
  };
  const NEGATIVE = {
    es: 'Exporta el video y el archivo SRT. No necesitas una cuenta.',
    pt: 'Grave e exporte de graça, sem marca d’água.',
    fr: 'Filmez et exportez gratuitement, sans filigrane. Idéal pour vos vidéos.',
    de: 'Kostenlos aufnehmen und exportieren, ohne Wasserzeichen. Kein Konto nötig.',
    ar: 'تسجيل وتصدير مجانًا بلا علامة مائية. بالطبع يمكنك مشاركة الملف.',
  };
  const OFF = { EXPO_PUBLIC_FLAG_VOICE_FOLLOW: 'off', EXPO_PUBLIC_FLAG_CAPTIONS: 'off' };

  for (const [key, byLang] of Object.entries(SAMPLES)) {
    const flag = key === 'burnInAppTerms' ? 'burnIn' : key;
    it.each(Object.entries(byLang))(`flags ${key} promised in %s`, (lang, text) => {
      expect(conflicts(OFF, { [`${lang}.txt`]: text }, ['aiStudio']).map((c) => c.flag)).toContain(flag);
    });
  }

  it.each(Object.entries(NEGATIVE))('flags nothing in plain %s copy', (lang, text) => {
    expect(conflicts(OFF, { [`${lang}.txt`]: text }, ['aiStudio'])).toEqual([]);
  });
});

describe('texts that storeClaims reads', () => {
  const { reviewNotesText, localizedDraftTexts, textsForProfile, metadataProblems } = require('../storeClaims');

  it('reads only the paste-ready block of the App Review notes', () => {
    const md = '# Notes\nBurn-in is off; the AI Studio is hidden.\n\n## Notes (paste-ready)\n\n```\nRecord a take.\n```\n\n## Check\nNo burn-in.';
    expect(reviewNotesText(md)).toBe('Record a take.');
  });

  it('reads the language sections of the localized draft, not its status notes', () => {
    const md = 'Status: no AI Script Studio and no burned-in captions.\n\n---\n\n## Spanish\n\n**Subtitle (iOS):** Teleprompter\n\n---\n\n## German\n\nText DE';
    const texts = localizedDraftTexts(md, 'draft.md');
    expect(Object.keys(texts)).toEqual(['draft.md#Spanish', 'draft.md#German']);
    expect(Object.values(texts).join('\n')).not.toMatch(/AI|burn/);
  });

  it('checks the TestFlight notes against the testflight profile only', () => {
    const texts = { 'store/testflight/what_to_test.en-US.txt': 'a', 'store/metadata/en-US/description.txt': 'b' };
    expect(Object.keys(textsForProfile(texts, 'testflight')).sort()).toEqual(Object.keys(texts).sort());
    expect(Object.keys(textsForProfile(texts, 'play'))).toEqual(['store/metadata/en-US/description.txt']);
  });

  it('flags trademarks and "AI" in names, subtitles and keywords (guideline 2.3.7), not generic words', () => {
    expect(metadataProblems({ 'store/metadata/en-US/keywords.txt': 'prompter,tiktok,reels,shorts' })).toEqual([
      { rule: 'trademark', file: 'store/metadata/en-US/keywords.txt', word: 'tiktok' },
    ]);
    expect(metadataProblems({ 'store/metadata/he/keywords.txt': 'תסריט,טיקטוק,רילס' })).toEqual([{ rule: 'trademark', file: 'store/metadata/he/keywords.txt', word: 'טיקטוק' }]);
    expect(metadataProblems({ 'store/metadata/en-US/keywords.txt': 'prompter,ai,script' })).toEqual([{ rule: 'ai', file: 'store/metadata/en-US/keywords.txt', word: 'ai' }]);
    expect(metadataProblems({ 'store/play/en-US/title.txt': 'Teleprompter for YouTube' })).toEqual([{ rule: 'trademark', file: 'store/play/en-US/title.txt', word: 'YouTube' }]);
    expect(metadataProblems({ 'store/metadata/en-US/description.txt': 'Post to TikTok' })).toEqual([]);
    expect(metadataProblems({ 'store/metadata/en-US/keywords.txt': 'prompter,reels,shorts,said,maid' })).toEqual([]);
  });
});

describe('the real store texts against every release profile', () => {
  const fs = require('fs');
  const path = require('path');
  const { storeTexts, docTexts, shotTexts, textsForProfile, metadataProblems } = require('../storeClaims');
  const { RELEASE_PROFILES } = require('../releaseProfiles');
  const eas = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../eas.json'), 'utf8'));
  const texts = { ...storeTexts(), ...docTexts(), ...shotTexts() };

  it('reads the review notes, the TestFlight notes and the five localized drafts', () => {
    const keys = Object.keys(texts);
    expect(keys).toEqual(expect.arrayContaining(['docs/launch/app-review-notes.md#notes', 'store/testflight/what_to_test.en-US.txt', 'store/testflight/what_to_test.he.txt']));
    expect(keys.filter((k) => k.startsWith('docs/launch/store-listing-localized-draft.md#'))).toHaveLength(5);
  });

  it.each(RELEASE_PROFILES)('promise nothing that is off in "%s"', (profile) => {
    expect(conflicts(eas.build[profile].env ?? {}, textsForProfile(texts, profile), ['aiStudio'])).toEqual([]);
  });

  it('carry no trademark or "AI" in names, subtitles and keywords', () => {
    expect(metadataProblems(texts)).toEqual([]);
  });
});
