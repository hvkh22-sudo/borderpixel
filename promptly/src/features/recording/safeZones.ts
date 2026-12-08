/**
 * Short-video safe-zone guide (record screen, preview only). Pure geometry.
 *
 * TikTok, Reels and Shorts draw their own buttons, captions and account line over a vertical
 * video. The guide shades the union of those areas so the creator keeps their face and key
 * text clear. The fractions are deliberately generous approximations taken from the apps'
 * on-screen layouts, not official specifications (they change between app versions); the UI
 * says "approximate".
 *
 * The guide is drawn over the camera preview, which shows the 9:16 frame scaled to cover the
 * screen; on tall phones the frame's sides are cropped in the preview. Bands are computed in
 * frame coordinates and then clipped to the screen.
 */

/** Fractions of the 9:16 frame that platform UI may cover. */
export const SAFE_ZONE = {
  /** Status/top bar, "Following / For you" tabs, search. */
  top: 0.12,
  /** Caption, account name, sound/music line, progress bar, tab bar. */
  bottom: 0.22,
  /** Like / comment / share / profile column. */
  right: 0.15,
  /** A small margin; captions start a little in from the edge. */
  left: 0.05,
} as const;

export interface Band {
  side: 'top' | 'bottom' | 'left' | 'right';
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Bands to shade on a screen of `screenW` x `screenH` showing a `frameAspect` (w/h) frame with
 * cover scaling. Empty for a landscape screen (the guide is for vertical video only).
 */
export function safeZoneBands(screenW: number, screenH: number, frameAspect = 9 / 16): Band[] {
  if (screenW <= 0 || screenH <= 0 || screenW > screenH) return [];
  // Cover: the frame fills the screen; the overflowing dimension is cropped evenly.
  const scale = Math.max(screenW / frameAspect, screenH);
  const frameH = scale;
  const frameW = scale * frameAspect;
  const fx = (screenW - frameW) / 2;
  const fy = (screenH - frameH) / 2;
  const clip = (b: Band): Band | null => {
    const x0 = Math.max(0, b.x);
    const y0 = Math.max(0, b.y);
    const x1 = Math.min(screenW, b.x + b.width);
    const y1 = Math.min(screenH, b.y + b.height);
    return x1 - x0 > 0.5 && y1 - y0 > 0.5 ? { side: b.side, x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
  };
  const top = frameH * SAFE_ZONE.top;
  const bottom = frameH * SAFE_ZONE.bottom;
  const middleY = fy + top;
  const middleH = frameH - top - bottom;
  const bands: (Band | null)[] = [
    clip({ side: 'top', x: fx, y: fy, width: frameW, height: top }),
    clip({ side: 'bottom', x: fx, y: fy + frameH - bottom, width: frameW, height: bottom }),
    // Sides only between the bands, so nothing is shaded twice.
    clip({ side: 'left', x: fx, y: middleY, width: frameW * SAFE_ZONE.left, height: middleH }),
    clip({ side: 'right', x: fx + frameW * (1 - SAFE_ZONE.right), y: middleY, width: frameW * SAFE_ZONE.right, height: middleH }),
  ];
  return bands.filter((b): b is Band => b !== null);
}
