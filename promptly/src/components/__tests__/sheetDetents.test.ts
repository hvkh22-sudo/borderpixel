import { createSheetDetents } from '../sheetDetents';

describe('New video sheet height', () => {
  it('opens at half height on a regular iPhone, draggable to tall', () => {
    expect(createSheetDetents({ fontScale: 1, height: 874 }, false)).toEqual([0.55, 0.9]);
  });

  it('opens tall where four options would not fit at half height', () => {
    expect(createSheetDetents({ fontScale: 1, height: 1366 }, true)).toEqual([0.9]); // iPad card
    expect(createSheetDetents({ fontScale: 1.5, height: 874 }, false)).toEqual([0.9]); // large text
    expect(createSheetDetents({ fontScale: 1, height: 667 }, false)).toEqual([0.9]); // iPhone SE
  });
});
