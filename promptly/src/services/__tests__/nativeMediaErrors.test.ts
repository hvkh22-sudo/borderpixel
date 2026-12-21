import { isCancelledError, isInterruptedError } from '../nativeMediaErrors';

const err = (code: unknown) => Object.assign(new Error('x'), { code });

describe('promptly-media error codes', () => {
  it('recognizes an interruption in both spellings (iOS sends ERR_INTERRUPTED)', () => {
    expect(isInterruptedError(err('ERR_INTERRUPTED'))).toBe(true);
    expect(isInterruptedError(err('Interrupted'))).toBe(true);
    expect(isInterruptedError(err('ERR_CANCELLED'))).toBe(false);
    expect(isInterruptedError(err('ExportFailed'))).toBe(false);
  });

  it('recognizes a cancellation in both spellings', () => {
    expect(isCancelledError(err('ERR_CANCELLED'))).toBe(true);
    expect(isCancelledError(err('Cancelled'))).toBe(true);
    expect(isCancelledError(err('ERR_INTERRUPTED'))).toBe(false);
  });

  it('treats anything without a code as neither', () => {
    for (const e of [null, undefined, 'Interrupted', 42, new Error('Interrupted'), {}]) {
      expect(isInterruptedError(e)).toBe(false);
      expect(isCancelledError(e)).toBe(false);
    }
  });
});
