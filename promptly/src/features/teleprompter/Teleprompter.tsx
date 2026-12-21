/**
 * Teleprompter renderer. Scrolling runs on the UI thread (Reanimated shared
 * values + frame callback); React only re-renders when the script, settings
 * or the spoken-text highlight change — never per frame.
 *
 * Geometry: content is translated by -offset. The first line starts at the
 * reading line (topPad = viewport * readingLine), so offset === line centre
 * puts that line exactly on the reading line.
 *
 * The script is rendered as one memoized <Text> per hard line (ScriptChunk),
 * not one giant <Text>: a Voice Follow highlight update then re-renders and
 * re-measures only the chunk whose spoken boundary moved. A line longer than
 * RENDER_CHUNK_MAX_CHARS (a script pasted as one paragraph) is split into
 * soft chunks, preferably after a sentence end (splitRenderChunks). Per-chunk layouts
 * are merged into one script-wide LineIndex (buildChunkedLineIndex), so the
 * charOffset → scroll offset contract is unchanged.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { I18nManager, Platform, StyleSheet, View, type LayoutChangeEvent, type TextLayoutEvent } from 'react-native';
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  type FrameInfo,
  useAnimatedStyle,
  useFrameCallback,
  useReducedMotion,
  useSharedValue,
  withDecay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { PrompterSettings, ScrollMode } from '../../state/settings';
import { countWords } from '../voice-follow/text';
import { majorityDirection, scriptTextAlign } from './textDirection';
import { BLOCK_SIZE, ChunkBlock, blockSpokenEnd, stripChunkRlm } from './ScriptChunk';
import {
  type ChunkLayout,
  type LineIndex,
  buildChunkedLineIndex,
  followAnimationMs,
  frameDeltaMs,
  lineAtY,
  lineForChar,
  lineOnReadingLine,
  pixelsPerSecond,
  remapOffset,
  scrollOffsetForChar,
  splitRenderChunks,
  timedStep,
  timedWordCount,
} from './scrollModel';

/** A letter or digit: text a spoken word could match (punctuation and spaces are skipped). */
const WORD_CHAR_RE = /[\p{L}\p{N}]/u;

export interface TeleprompterHandle {
  restart(): void;
  jumpToChar(charOffset: number): void;
  nudgeLines(lines: number): void;
}

interface Props {
  script: string;
  settings: PrompterSettings;
  mode: ScrollMode;
  /** Timed mode: whether the prompter is moving. */
  playing: boolean;
  /** Voice mode: character offset the speaker has reached. */
  followCharOffset: number | null;
  /** Text before this offset is shown dimmed (already spoken). */
  highlightCharOffset?: number;
  /** User tapped a line (Voice mode resync / section jump). */
  onTapChar?: (charOffset: number) => void;
  /**
   * User finished dragging. Voice mode: the first character of the line left on the reading line
   * (the caller resyncs Voice Follow there, as for a tap); null in Timed/Manual mode.
   */
  onUserScroll?: (charAtReadingLine: number | null) => void;
  /** Reached the end of the script in timed mode. */
  onEnd?: () => void;
  /** Timed: playing started with the prompter at the end of the script, so it went back to the top first. */
  onRestartFromEnd?: () => void;
}

export const Teleprompter = forwardRef<TeleprompterHandle, Props>(function Teleprompter(
  { script, settings, mode, playing, followCharOffset, highlightCharOffset = 0, onTapChar, onUserScroll, onEnd, onRestartFromEnd },
  ref,
) {
  const reducedMotion = useReducedMotion();
  const [viewport, setViewport] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const lineIndexRef = useRef<LineIndex | null>(null);
  const chunks = useMemo(() => splitRenderChunks(script), [script]);
  const blockStarts = useMemo(() => Array.from({ length: Math.ceil(chunks.length / BLOCK_SIZE) }, (_, b) => b * BLOCK_SIZE), [chunks]);
  const chunksRef = useRef(chunks);
  // Kept by chunk index: a chunk whose text and position did not change does
  // not report its layout again, so its last report stays valid.
  const chunkLayouts = useRef<ChunkLayout[]>([]);
  const rebuildTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const offset = useSharedValue(0);
  const maxOffset = useSharedValue(0);
  const pps = useSharedValue(0);
  const running = useSharedValue(false);
  const dragging = useSharedValue(false);
  const endNotified = useSharedValue(false);
  /** A restart/jump animation owns `offset`; the timed frame callback must not write it. */
  const animating = useSharedValue(false);
  const animGen = useSharedValue(0);
  /** Timestamp of the last Timed frame while running; null after a pause, so the gap is not integrated. */
  const lastFrameTs = useSharedValue<number | null>(null);

  const topPad = viewport * settings.readingLine;
  // Never 0 (a script of emoji or pause marks only), or Timed mode would not scroll at all.
  const wordCount = useMemo(() => timedWordCount(script, countWords(script)), [script]);
  // Direction follows the script's content, not the UI language: the dominant script, so a
  // Hebrew script that opens with a Latin title still reads right-to-left (same rule as the editor).
  const direction = useMemo(() => majorityDirection(script), [script]);
  // Android ignores writingDirection and takes each line's base direction from its first strong
  // letter, so Latin-first lines of a right-to-left script get an RLM (iOS honours writingDirection).
  const rtlLines = Platform.OS === 'android' && direction === 'rtl';

  // Read by rebuildIndex, which must keep a stable identity (a new one would reset the index).
  const speedRef = useRef({ wordCount, wpm: settings.wpm });
  useLayoutEffect(() => {
    speedRef.current = { wordCount, wpm: settings.wpm };
  }, [wordCount, settings.wpm]);

  const rebuildIndex = useCallback(() => {
    rebuildTimer.current = null;
    const idx = buildChunkedLineIndex(chunksRef.current, chunkLayouts.current);
    if (!idx) return;
    const prev = lineIndexRef.current;
    // The scroll bounds and speed follow the new layout now, before the offset is remapped:
    // the timed frame callback can run before React re-renders, and a stale (smaller) maxOffset
    // would clamp the remapped offset back to the old end and report the end of the script.
    maxOffset.value = idx.contentHeight;
    pps.value = pixelsPerSecond(idx.contentHeight, speedRef.current.wordCount, speedRef.current.wpm);
    // Reflow (rotation, font size, width): stay on the same text instead of the same pixel,
    // which would land elsewhere or past the new end. A running animation retargets itself.
    if (prev && !animating.value && !dragging.value && (prev.contentHeight !== idx.contentHeight || prev.lines.length !== idx.lines.length)) {
      offset.value = remapOffset(prev, idx, offset.value);
      if (offset.value < idx.contentHeight) endNotified.value = false;
    }
    lineIndexRef.current = idx;
    setContentHeight(idx.contentHeight);
  }, [animating, dragging, offset, endNotified, maxOffset, pps]);

  useEffect(() => {
    chunksRef.current = chunks;
    chunkLayouts.current.length = chunks.length;
    lineIndexRef.current = null;
    rebuildIndex();
  }, [chunks, rebuildIndex]);

  useEffect(
    () => () => {
      if (rebuildTimer.current) clearTimeout(rebuildTimer.current);
    },
    [],
  );

  // Many chunks report layout in one native batch: rebuild the index once.
  const scheduleRebuild = useCallback(() => {
    if (!rebuildTimer.current) rebuildTimer.current = setTimeout(rebuildIndex, 0);
  }, [rebuildIndex]);

  const onChunkLayout = useCallback(
    (index: number, y: number) => {
      chunkLayouts.current[index] = { ...chunkLayouts.current[index], y };
      scheduleRebuild();
    },
    [scheduleRebuild],
  );

  const onChunkTextLayout = useCallback(
    (index: number, e: TextLayoutEvent, hasRlm: boolean) => {
      // hasRlm comes from the render that produced this layout, so it cannot disagree with it.
      const lines = stripChunkRlm(
        e.nativeEvent.lines.map((l) => ({ text: l.text, y: l.y, height: l.height })),
        hasRlm,
      );
      chunkLayouts.current[index] = { ...chunkLayouts.current[index], lines };
      scheduleRebuild();
    },
    [scheduleRebuild],
  );

  /** withTiming on `offset` that the timed frame callback will not cancel. */
  const animateTo = useCallback(
    (target: number, duration: number) => {
      const gen = animGen.value + 1;
      animGen.value = gen;
      animating.value = true;
      offset.value = withTiming(target, { duration }, () => {
        'worklet';
        // A newer animation may have replaced this one; it clears the flag itself.
        if (animGen.value === gen) animating.value = false;
      });
    },
    [offset, animating, animGen],
  );

  // Also set by rebuildIndex on a layout change; this covers speed and script changes.
  useEffect(() => {
    maxOffset.value = contentHeight;
    pps.value = pixelsPerSecond(contentHeight, wordCount, settings.wpm);
  }, [contentHeight, wordCount, settings.wpm, maxOffset, pps]);

  /** Glide back to the top (Restart button, or Timed play from the end of the script). */
  const restart = useCallback(() => {
    cancelAnimation(offset);
    endNotified.value = false;
    animateTo(0, reducedMotion ? 0 : 300);
  }, [offset, endNotified, reducedMotion, animateTo]);

  // Read through a ref: the running effect below must only re-run when playing or the mode changes.
  const onRestartFromEndRef = useRef(onRestartFromEnd);
  useLayoutEffect(() => {
    onRestartFromEndRef.current = onRestartFromEnd;
  }, [onRestartFromEnd]);

  useEffect(() => {
    running.value = mode === 'timed' && playing;
    // Start or resume: the first frame starts the clock instead of integrating the pause.
    lastFrameTs.value = null;
    if (!running.value) return;
    endNotified.value = false;
    // Play (button, key, remote) or a take start with the prompter at the end of the script: the
    // first frame would report the end again and stop playing. Start over from the top instead.
    // One place for every way playing starts.
    if (maxOffset.value > 0 && offset.value >= maxOffset.value - 1 && !animating.value) {
      restart();
      onRestartFromEndRef.current?.();
    }
  }, [mode, playing, running, endNotified, lastFrameTs, maxOffset, offset, animating, restart]);

  // Read through a ref so the frame callback keeps one identity when the parent passes a new onEnd.
  const onEndRef = useRef(onEnd);
  useLayoutEffect(() => {
    onEndRef.current = onEnd;
  }, [onEnd]);
  const notifyEnd = useCallback(() => onEndRef.current?.(), []);

  // Stable identity (reads only shared values and stable functions): Reanimated re-registers a
  // frame callback whose identity changes, and the record screen re-renders several times a second.
  // Each frame is timed from frame timestamps, so re-registration cannot re-time the speed either.
  const onFrame = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      if (!running.value) {
        lastFrameTs.value = null;
        return;
      }
      const dt = frameDeltaMs(frame.timestamp, lastFrameTs.value);
      lastFrameTs.value = frame.timestamp;
      const next = timedStep(offset.value, pps.value, dt, maxOffset.value, dragging.value || animating.value);
      if (next === null) return;
      if (next >= maxOffset.value) {
        offset.value = maxOffset.value;
        if (!endNotified.value) {
          endNotified.value = true;
          scheduleOnRN(notifyEnd);
        }
      } else {
        offset.value = next;
      }
    },
    [running, lastFrameTs, offset, pps, maxOffset, dragging, animating, endNotified, notifyEnd],
  );
  useFrameCallback(onFrame);

  /** Char the last jumpToChar put on the reading line; kept until Voice Follow reports other text. */
  const jumpAnchorRef = useRef<number | null>(null);

  // Voice Follow: glide to the speaker's line.
  useEffect(() => {
    if (mode !== 'voice' || followCharOffset == null || !lineIndexRef.current || viewport === 0) return;
    let followChar = followCharOffset;
    const anchor = jumpAnchorRef.current;
    // A tap resyncs Voice Follow to the end of the word before the tapped line (that word is read,
    // the tapped one is not). Following that offset would pull the view back to the previous line.
    if (anchor != null && followCharOffset <= anchor && !WORD_CHAR_RE.test(script.slice(followCharOffset, anchor))) followChar = anchor;
    else jumpAnchorRef.current = null;
    const target = scrollOffsetForChar(lineIndexRef.current, followChar, viewport, settings.readingLine, topPad);
    const lineHeight = settings.fontSize * settings.lineHeight;
    if (Math.abs(target - offset.value) < 1) return;
    if (reducedMotion) offset.value = target;
    else animateTo(target, followAnimationMs(target - offset.value, lineHeight));
    // contentHeight: re-run once the line index is first built.
  }, [followCharOffset, script, mode, viewport, topPad, settings.readingLine, settings.fontSize, settings.lineHeight, offset, reducedMotion, animateTo, contentHeight]);

  const jumpToChar = useCallback(
    (charOffset: number) => {
      const idx = lineIndexRef.current;
      if (!idx || viewport === 0) return;
      cancelAnimation(offset);
      jumpAnchorRef.current = charOffset;
      // Place the line's centre on the reading line (see geometry note).
      const li = lineForChar(idx, charOffset);
      const line = idx.lines[li];
      if (line) animateTo(line.y + line.height / 2, reducedMotion ? 0 : 250);
    },
    [offset, viewport, reducedMotion, animateTo],
  );

  useImperativeHandle(
    ref,
    () => ({
      restart,
      jumpToChar,
      nudgeLines: (lines: number) => {
        const lh = settings.fontSize * settings.lineHeight;
        cancelAnimation(offset);
        animateTo(Math.max(0, Math.min(maxOffset.value, offset.value + lines * lh)), 200);
      },
    }),
    [restart, jumpToChar, offset, settings.fontSize, settings.lineHeight, maxOffset, animateTo],
  );

  const handleTap = useCallback(
    (y: number) => {
      const idx = lineIndexRef.current;
      if (!idx || !onTapChar) return;
      const contentY = y - topPad + offset.value;
      const li = lineAtY(idx, contentY);
      if (li >= 0) onTapChar(idx.starts[li]!);
    },
    [onTapChar, topPad, offset],
  );

  const userScrolled = useCallback(() => {
    const idx = lineIndexRef.current;
    if (mode !== 'voice' || !idx) {
      onUserScroll?.(null);
      return;
    }
    const li = lineOnReadingLine(idx, offset.value);
    const char = li >= 0 ? idx.starts[li]! : 0;
    // Like a tap: the follow effect keeps this line until Voice Follow reports text past it.
    // Without the anchor the next re-layout (recording start, A+, rotation) glides back to the
    // speaker's old position.
    jumpAnchorRef.current = char;
    onUserScroll?.(char);
  }, [onUserScroll, mode, offset]);

  const pan = usePanGesture({
    testID: 'teleprompter-pan',
    minDistance: 6,
    onActivate: () => {
      'worklet';
      dragging.value = true;
      animating.value = false;
      cancelAnimation(offset);
    },
    onUpdate: (e) => {
      'worklet';
      offset.value = Math.max(0, Math.min(maxOffset.value, offset.value - e.changeY));
    },
    onDeactivate: (e) => {
      'worklet';
      dragging.value = false;
      if (mode === 'manual') {
        offset.value = withDecay({ velocity: -e.velocityY, clamp: [0, maxOffset.value] });
      }
      scheduleOnRN(userScrolled);
    },
  });

  const tap = useTapGesture({
    testID: 'teleprompter-tap',
    runOnJS: true,
    onActivate: (e) => handleTap(e.y),
  });

  const gesture = useCompetingGestures(pan, tap);

  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: topPad - offset.value }, { scaleX: settings.mirror ? -1 : 1 }],
  }));

  const onLayout = (e: LayoutChangeEvent) => setViewport(e.nativeEvent.layout.height);

  const spokenEnd = Math.max(0, Math.min(highlightCharOffset, script.length));
  // Stable across highlight updates so memoized chunks can skip rendering.
  const textStyle = useMemo(
    () =>
      ({
        fontSize: settings.fontSize,
        lineHeight: settings.fontSize * settings.lineHeight,
        fontWeight: settings.fontWeight,
        textAlign: scriptTextAlign(settings.align, direction, I18nManager.isRTL),
        writingDirection: direction,
        color: settings.highContrast ? '#FFFF00' : '#FFFFFF',
        opacity: settings.textOpacity,
      }) as const,
    [settings.fontSize, settings.lineHeight, settings.fontWeight, settings.align, settings.highContrast, settings.textOpacity, direction],
  );

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.viewport} onLayout={onLayout} accessibilityRole="text" accessibilityLabel={script}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${settings.highContrast ? 0.85 : settings.backdropOpacity})` }]} />
        {settings.showReadingGuide && viewport > 0 ? (
          <View
            pointerEvents="none"
            style={[
              styles.guide,
              {
                top: topPad - (settings.fontSize * settings.lineHeight) / 2 - 4,
                height: settings.fontSize * settings.lineHeight + 8,
              },
            ]}
          />
        ) : null}
        <Animated.View style={[styles.content, { width: `${Math.round(settings.textWidth * 100)}%` }, contentStyle]}>
          {blockStarts.map((first) => (
            <ChunkBlock
              key={first}
              first={first}
              chunks={chunks}
              spokenEnd={blockSpokenEnd(chunks, first, spokenEnd)}
              style={textStyle}
              rtlLines={rtlLines}
              onChunkLayout={onChunkLayout}
              onChunkTextLayout={onChunkTextLayout}
            />
          ))}
          <View style={{ height: viewport }} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  viewport: { flex: 1, overflow: 'hidden' },
  content: { alignSelf: 'center' },
  guide: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.25)',
  },
});
