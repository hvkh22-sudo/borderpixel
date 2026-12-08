import { SAFE_ZONE, safeZoneBands } from '../safeZones';

const bySide = (bands: ReturnType<typeof safeZoneBands>) => Object.fromEntries(bands.map((b) => [b.side, b]));

describe('safeZoneBands', () => {
  it('matches the frame exactly on a 9:16 screen', () => {
    const b = bySide(safeZoneBands(900, 1600));
    expect(b.top).toEqual({ side: 'top', x: 0, y: 0, width: 900, height: 1600 * SAFE_ZONE.top });
    expect(b.bottom!.y + b.bottom!.height).toBeCloseTo(1600);
    expect(b.bottom!.height).toBeCloseTo(1600 * SAFE_ZONE.bottom);
    expect(b.right!.x + b.right!.width).toBeCloseTo(900);
    expect(b.right!.width).toBeCloseTo(900 * SAFE_ZONE.right);
    expect(b.left!.x).toBe(0);
    // Side bands sit between the top and bottom bands.
    expect(b.right!.y).toBeCloseTo(b.top!.height);
    expect(b.right!.y + b.right!.height).toBeCloseTo(b.bottom!.y);
  });

  it('accounts for the sides cropped by cover scaling on a tall phone', () => {
    // 390 x 844 (19.5:9): the 9:16 frame is 474.75 wide, 42.4 pt cropped on each side.
    const b = bySide(safeZoneBands(390, 844));
    const frameW = 844 * (9 / 16);
    const crop = (frameW - 390) / 2;
    expect(b.top).toMatchObject({ x: 0, width: 390, height: 844 * SAFE_ZONE.top });
    expect(b.right!.width).toBeCloseTo(frameW * SAFE_ZONE.right - crop);
    // The left margin is smaller than the crop, so it is entirely off screen.
    expect(b.left).toBeUndefined();
  });

  it('crops top and bottom on a short, wide portrait screen (iPad)', () => {
    const b = bySide(safeZoneBands(820, 1180));
    const frameH = 820 / (9 / 16);
    const crop = (frameH - 1180) / 2;
    expect(b.top!.y).toBe(0);
    expect(b.top!.height).toBeCloseTo(frameH * SAFE_ZONE.top - crop);
    expect(b.right!.width).toBeCloseTo(820 * SAFE_ZONE.right);
  });

  it('draws nothing in landscape or before layout', () => {
    expect(safeZoneBands(844, 390)).toEqual([]);
    expect(safeZoneBands(0, 0)).toEqual([]);
  });
});
