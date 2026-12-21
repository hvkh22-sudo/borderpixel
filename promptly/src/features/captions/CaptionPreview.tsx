/** In-app caption rendering that mirrors the native burn-in styles. */
import { StyleSheet, Text, View } from 'react-native';

import { RLM, cueDirection, textNeedsRlm } from '../teleprompter/textDirection';
import { CAPTION_POSITION_Y, CAPTION_STYLES, type CaptionPosition, type CaptionStyleId } from './captionStyles';

interface Props {
  text: string | null;
  styleId: CaptionStyleId;
  position: CaptionPosition;
  /** Width of the rendered video frame, used to scale font size like the export. */
  frameWidth: number;
  /**
   * Index of the spoken word to highlight (from activeWordIndex), or -1.
   * Ignored when the style has no highlight colour.
   */
  activeWord?: number;
}

export function CaptionPreview({ text, styleId, position, frameWidth, activeWord = -1 }: Props) {
  // A blank cue (e.g. ' ' after an edit) would draw an empty background pill; Save, burn-in and the
  // SRT drop it with the same trim test (burnInPayload, toSrt, hasCaptionText).
  if (!text?.trim()) return null;
  const s = CAPTION_STYLES[styleId];
  const shown = s.uppercase ? text.toUpperCase() : text;
  const highlight = s.highlightColor && activeWord >= 0 ? s.highlightColor : null;
  // Same size as the export (video width x ratio), with no minimum: a floor made the smallest
  // preview (the 180pt editor frame) wrap differently from the video. The smallest style there is
  // still about 9pt.
  const fontSize = frameWidth * s.fontSizeRatio;
  const padH = fontSize * 0.45;
  // Native renderers wrap the text itself at 0.86 x video width and add the padding outside it, so
  // the band the box is centred in is that width plus both paddings (kept inside the frame).
  const inset = Math.max(0, frameWidth * 0.07 - padH);
  // Native renderers centre the box on positionY (the centre of the caption block). An anchor whose
  // centre line sits at Y, with the box centred in it, does that for any line count without
  // measuring, so there is no first-frame jump.
  const y = CAPTION_POSITION_Y[position];
  const anchor = { left: inset, right: inset, top: `${Math.max(0, 2 * y - 1) * 100}%`, bottom: `${Math.max(0, 1 - 2 * y) * 100}%` } as const;
  return (
    // Visual overlay only: the cue text is editable in the cue list, and reading captions aloud
    // while the video plays would talk over its audio.
    <View testID="caption-preview-anchor" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.wrap, anchor]}>
      <View testID="caption-preview-box" style={[s.backgroundColor ? { backgroundColor: s.backgroundColor, borderRadius: fontSize * 0.3 } : null, { paddingHorizontal: padH, paddingVertical: fontSize * 0.25 }]}>
        <Text
          testID="caption-preview-text"
          maxFontSizeMultiplier={1}
          style={{
            fontSize,
            maxWidth: frameWidth * 0.86,
            lineHeight: fontSize * 1.2,
            fontWeight: s.fontWeight,
            color: s.textColor,
            textAlign: 'center',
            // The direction the exported video and SRT resolve to, not the cue's majority: export
            // renderers go by the first strong letter (after any RLM).
            writingDirection: cueDirection(text),
            textShadowColor: s.strokeColor ?? 'transparent',
            textShadowRadius: s.strokeColor ? frameWidth * s.strokeWidthRatio * 2 : 0,
          }}
        >
          {/* Android ignores writingDirection: a Latin-first RTL cue needs the RLM the burn-in and SRT
              add, or the preview lays it out LTR. A separate child, so word indices do not move. */}
          {textNeedsRlm(text) ? RLM : null}
          {highlight
            ? shown.split(' ').map((w, i, all) => (
                <Text key={i} testID={i === activeWord ? 'caption-active-word' : undefined} style={i === activeWord ? { color: highlight } : null}>
                  {i < all.length - 1 ? `${w} ` : w}
                </Text>
              ))
            : shown}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
});
