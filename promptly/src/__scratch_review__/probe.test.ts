import { templatesFor, unfilledBlanks } from '../features/scripts/templates';
import { stripMarkdown, importTextFile, titleFromFileName, normalizeScriptText } from '../features/scripts/textImport';
import { countPauses, markSpans, hasMarks, styledPieces } from '../features/teleprompter/marks';
import { estimateSpeakingSeconds, tokenize, countWords } from '../features/voice-follow/text';
import { fitReport } from '../features/scripts/fit';
import { sampleScriptFor } from '../features/scripts/sample';

test('probe', () => {
  for (const lang of ['en', 'he', 'es', 'pt', 'fr', 'de', 'ar']) {
    for (const tpl of templatesFor(lang)) {
      const opens = (tpl.body.match(/\[/g) || []).length;
      const closes = (tpl.body.match(/\]/g) || []).length;
      const b = unfilledBlanks(tpl.body).length;
      const sec = estimateSpeakingSeconds(tpl.body, 150);
      if (opens !== b || closes !== b) console.log('MISMATCH', lang, tpl.id, opens, closes, b);
      console.log(lang, tpl.id, 'blanks', b, 'est', sec, 'target', tpl.targetSec, 'marks', hasMarks(tpl.body));
    }
    const s = sampleScriptFor(lang);
    console.log('sample', lang, hasMarks(s.body), unfilledBlanks(s.body).length);
  }
  const enc = (s: string) => new TextEncoder().encode(s);
  console.log(JSON.stringify(importTextFile(enc('Say *this* now // ok\n2 * 3 * 4\nsnake_case_name and _x_'), 'a.md')));
  console.log(JSON.stringify(importTextFile(enc('Say *this* now'), 'a.txt')));
  console.log(JSON.stringify(stripMarkdown('[blank] and [link](http://x) and - [ ] task')));
  console.log(countPauses('*a // b*'), JSON.stringify(markSpans('*a // b*')));
  console.log(countPauses('http://x.com // y'), countPauses('a//b'));
  console.log(JSON.stringify(fitReport(14)), JSON.stringify(fitReport(91)), JSON.stringify(fitReport(15)));
  console.log(titleFromFileName('content://com.android.providers/document/123'), titleFromFileName('My notes.TXT'), titleFromFileName('.txt'));
  console.log(JSON.stringify(tokenize('עשרים וחמש שנים').map(t=>t.norm)), JSON.stringify(tokenize('שנים עשר חודשים').map(t=>t.norm)));
  console.log(JSON.stringify(tokenize('אחת עשרה').map(t=>t.norm)), JSON.stringify(tokenize('שבע עשרה').map(t=>t.norm)));
  console.log(countWords('twenty five'), countWords('a // b'));
  console.log(JSON.stringify(styledPieces('', 0)), JSON.stringify(styledPieces(' ', 1)));
  console.log(JSON.stringify(normalizeScriptText('a  \nb​')));
});
