/**
 * The preview must lay a cue out in the same base direction as the exported video and SRT. Both
 * native burn-in renderers (iOS natural paragraph direction, Android StaticLayout FIRSTSTRONG) and
 * SRT players take the paragraph direction from the first strong letter of the text they are
 * given, which already carries the RLM that burnInPayload / toSrt add.
 */
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import { CaptionPreview } from '../CaptionPreview';
import { burnInPayload } from '../burnIn';
import { toSrt } from '../captions';
import { RLM, detectDirection } from '../../teleprompter/textDirection';

type Node = { children: (Node | string)[]; props: Record<string, unknown>; type: unknown };

/** Paragraph direction a first-strong renderer gives the exported text (RLM counts as strong RTL). */
function exportedDirection(exported: string): 'rtl' | 'ltr' {
  return exported.startsWith(RLM) ? 'rtl' : detectDirection(exported);
}

function previewDirection(): unknown {
  const texts = screen.root!.queryAll((n) => typeof n.type === 'string' && StyleSheet.flatten(n.props.style as never)?.writingDirection !== undefined) as unknown as Node[];
  expect(texts.length).toBeGreaterThan(0);
  return StyleSheet.flatten(texts[0]!.props.style as never).writingDirection;
}

describe('CaptionPreview base direction matches the export', () => {
  const cases: [string, 'rtl' | 'ltr'][] = [
    // Hebrew-first, but more Latin letters than Hebrew: no RLM is added, and the first strong
    // letter (Hebrew) makes the burned-in and SRT paragraph right-to-left.
    ['היום נדבר על Apple Vision', 'rtl'],
    // Latin-first, Hebrew majority: the export adds an RLM.
    ['iPhone הוא הטלפון שלי', 'rtl'],
    ['שלום לכולם וברוכים הבאים', 'rtl'],
    ['Hello everyone and welcome', 'ltr'],
    // Latin-first, Latin majority, with a Hebrew word.
    ['Today we talk about שלום', 'ltr'],
  ];

  it.each(cases)('%s', async (text, expected) => {
    const cue = { id: 'c', startMs: 0, endMs: 1000, text };
    const burned = burnInPayload([cue], 'pop', 'lower', false).cues[0]!.text;
    const srt = toSrt([cue]).split('\n')[2]!;
    expect(exportedDirection(burned)).toBe(expected);
    expect(exportedDirection(srt)).toBe(expected);

    await render(<CaptionPreview text={text} styleId="pop" position="lower" frameWidth={360} />);
    expect(previewDirection()).toBe(expected);
  });
});
