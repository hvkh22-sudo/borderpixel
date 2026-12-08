import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ScriptChunkBody } from '../ScriptChunk';

const noop = () => {};
interface JsonNode {
  props: { style?: unknown };
  children: (JsonNode | string)[] | null;
}
/** Text runs in render order, each with the flattened style of the <Text> that holds it. */
function leafTexts() {
  const out: { text: string; style: Record<string, unknown> }[] = [];
  const walk = (n: JsonNode) => {
    for (const c of n.children ?? []) {
      if (typeof c === 'string') out.push({ text: c, style: StyleSheet.flatten(n.props.style as never) ?? {} });
      else walk(c);
    }
  };
  walk(screen.toJSON() as unknown as JsonNode);
  return out;
}

describe('ScriptChunk reading marks', () => {
  it('renders every character, styling emphasis and pauses in place', async () => {
    const text = 'Say *this* // now';
    await render(<ScriptChunkBody index={0} text={text} spoken={0} style={{}} onChunkLayout={noop} onChunkTextLayout={noop} />);
    const leaves = leafTexts();
    expect(leaves.map((l) => l.text).join('')).toBe(text);
    const emph = leaves.find((l) => l.text === 'this')!;
    expect(emph.style).toMatchObject({ textDecorationLine: 'underline' });
    const pause = leaves.find((l) => l.text === '//')!;
    expect(pause.style).toMatchObject({ fontWeight: '800' });
  });

  it('dims the spoken part across marks', async () => {
    await render(<ScriptChunkBody index={0} text="Say *this* now" spoken={6} style={{}} onChunkLayout={noop} onChunkTextLayout={noop} />);
    const leaves = leafTexts();
    expect(leaves.map((l) => l.text)).toEqual(['Say ', '*', 't', 'his', '*', ' now']);
    const dimmed = leaves.map((l) => l.style.opacity === 0.4);
    expect(dimmed).toEqual([true, true, true, false, false, false]);
  });

  it('keeps the plain path for lines without marks', async () => {
    await render(<ScriptChunkBody index={0} text="Plain line" spoken={3} style={{}} onChunkLayout={noop} onChunkTextLayout={noop} />);
    expect(leafTexts()).toEqual([
      { text: 'Pla', style: { opacity: 0.4 } },
      { text: 'in line', style: {} },
    ]);
  });
});
