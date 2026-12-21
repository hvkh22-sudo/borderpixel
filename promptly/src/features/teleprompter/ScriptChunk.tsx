/**
 * One hard line of the script, or one piece of a very long line (splitRenderChunks). Memoized: during Voice Follow only the chunk
 * whose spoken/unspoken boundary moves gets new props, so React re-renders and
 * the native text layout re-measures one paragraph instead of the whole script
 * (see docs/architecture/performance.md).
 */
import { memo } from 'react';

import type { ScriptChunk as Chunk } from './scrollModel';
import { StyleSheet, Text, type LayoutChangeEvent, type TextLayoutEvent, type TextStyle } from 'react-native';

import { palette } from '../../theme/tokens';
import { hasMarks, styledPieces, type MarkKind } from './marks';
import { RLM, lineNeedsRlm } from './textDirection';

export interface ScriptChunkProps {
  index: number;
  text: string;
  /** Characters of this chunk already spoken (0..text.length). */
  spoken: number;
  style: TextStyle;
  /**
   * Prefix an RLM so the line's base direction is right-to-left (Android, where `writingDirection`
   * is ignored, for a Latin-first line of a right-to-left script; see lineNeedsRlm). It is a separate
   * character before the script text, so offsets are unchanged; the chunk tells onChunkTextLayout it
   * was rendered, and the teleprompter drops it from the first reported layout line (stripChunkRlm).
   */
  rtlMark?: boolean;
  onChunkLayout: (index: number, y: number) => void;
  /** `hasRlm`: this render prefixed an RLM, so the first reported line holds one extra character. */
  onChunkTextLayout: (index: number, e: TextLayoutEvent, hasRlm: boolean) => void;
}

export function ScriptChunkBody({ index, text, spoken, style, rtlMark, onChunkLayout, onChunkTextLayout }: ScriptChunkProps) {
  // An empty line still takes one line of height, as inside a single <Text>.
  const content = text.length ? text : ' ';
  return (
    <Text
      style={style}
      maxFontSizeMultiplier={1}
      onLayout={(e: LayoutChangeEvent) => onChunkLayout(index, e.nativeEvent.layout.y)}
      onTextLayout={(e: TextLayoutEvent) => onChunkTextLayout(index, e, !!rtlMark)}
    >
      {rtlMark ? RLM : null}
      {hasMarks(content) ? (
        // Reading marks (marks.ts): styled in place, every character kept so offsets and layout do not move.
        styledPieces(content, spoken).map((p, i) => (
          <Text key={i} style={[MARK_STYLES[p.kind], p.spoken && styles.spoken]}>
            {p.text}
          </Text>
        ))
      ) : (
        <>
          {spoken > 0 ? <Text style={styles.spoken}>{content.slice(0, spoken)}</Text> : null}
          {content.slice(spoken)}
        </>
      )}
    </Text>
  );
}

export const ScriptChunk = memo(ScriptChunkBody);

/** Chunks per block: keeps per-update reconciliation at ~(blocks + BLOCK_SIZE) memo checks. */
export const BLOCK_SIZE = 32;

interface BlockProps {
  first: number;
  chunks: Chunk[];
  /** Script offset spoken, clamped to this block's range so other blocks keep equal props. */
  spokenEnd: number;
  style: TextStyle;
  /** Mark Latin-first lines with an RLM (Android, right-to-left script; see ScriptChunkProps.rtlMark). */
  rtlLines?: boolean;
  onChunkLayout: (index: number, y: number) => void;
  onChunkTextLayout: (index: number, e: TextLayoutEvent, hasRlm: boolean) => void;
}

/** Whether chunk text gets an RLM prefix: the one rule ScriptChunk and the layout index share. */
export function chunkHasRlm(text: string, rtlLines: boolean | undefined): boolean {
  return !!rtlLines && lineNeedsRlm(text, 'rtl');
}

/** Drops the RLM chunkHasRlm added from the first layout line, so line text lengths match script offsets. */
export function stripChunkRlm<T extends { text: string }>(lines: T[], hasRlm: boolean): T[] {
  if (!hasRlm || !lines.length || !lines[0]!.text.startsWith(RLM)) return lines;
  return [{ ...lines[0]!, text: lines[0]!.text.slice(RLM.length) }, ...lines.slice(1)];
}

/**
 * Renders chunks [first, first + BLOCK_SIZE) as siblings (a fragment, so the
 * native view tree is the same as rendering the chunks directly).
 */
function ChunkBlockBody({ first, chunks, spokenEnd, style, rtlLines, onChunkLayout, onChunkTextLayout }: BlockProps) {
  const out = [];
  const last = Math.min(chunks.length, first + BLOCK_SIZE);
  for (let i = first; i < last; i++) {
    const c = chunks[i]!;
    out.push(
      <ScriptChunk
        key={i}
        index={i}
        text={c.text}
        // Chunks fully before/after the boundary keep the same value (text.length or 0).
        spoken={Math.max(0, Math.min(spokenEnd - c.start, c.text.length))}
        style={style}
        rtlMark={chunkHasRlm(c.text, rtlLines)}
        onChunkLayout={onChunkLayout}
        onChunkTextLayout={onChunkTextLayout}
      />,
    );
  }
  return <>{out}</>;
}

export const ChunkBlock = memo(ChunkBlockBody);

/** Clamp the global spoken offset to block `b` (see BlockProps.spokenEnd). */
export function blockSpokenEnd(chunks: Chunk[], first: number, spokenEnd: number): number {
  const lastChunk = chunks[Math.min(chunks.length, first + BLOCK_SIZE) - 1]!;
  return Math.max(chunks[first]!.start, Math.min(spokenEnd, lastChunk.end));
}

const styles = StyleSheet.create({
  spoken: { opacity: 0.4 },
  // Underline as well as colour, so emphasis survives high-contrast (yellow) text and colour blindness.
  emphasis: { fontWeight: '800', color: palette.violet300, textDecorationLine: 'underline' },
  pause: { fontWeight: '800', color: palette.violet300 },
  markup: { opacity: 0.35 },
});

const MARK_STYLES: Record<MarkKind, TextStyle | undefined> = {
  text: undefined,
  emphasis: styles.emphasis,
  pause: styles.pause,
  markup: styles.markup,
};
