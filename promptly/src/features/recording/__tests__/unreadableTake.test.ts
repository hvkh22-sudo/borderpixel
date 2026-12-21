import { isUnreadableRecovered } from '../unreadableTake';

describe('isUnreadableRecovered', () => {
  const unreadable = { status: 'recovered' as const, durationMs: 0, width: null, height: null };

  it('is true for a recovered take whose file could not be read (no length, no size)', () => {
    expect(isUnreadableRecovered(unreadable)).toBe(true);
  });

  it('is false for a recovered take that was read', () => {
    expect(isUnreadableRecovered({ ...unreadable, durationMs: 4000, width: 1080, height: 1920 })).toBe(false);
    expect(isUnreadableRecovered({ ...unreadable, durationMs: 4000 })).toBe(false);
    expect(isUnreadableRecovered({ ...unreadable, width: 1080, height: 1920 })).toBe(false);
  });

  it('is false for a normally saved take, even one with no size or length on record', () => {
    expect(isUnreadableRecovered({ ...unreadable, status: 'ready' })).toBe(false);
  });
});
