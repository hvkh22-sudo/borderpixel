import { boundedMemo } from '../boundedMemo';

describe('boundedMemo', () => {
  it('computes each key once while it stays cached, and recomputes a changed key', () => {
    const compute = jest.fn((s: string) => s.length);
    const memo = boundedMemo(3, compute);
    expect(memo('one')).toBe(3);
    expect(memo('one')).toBe(3);
    expect(memo('three')).toBe(5);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('evicts the least recently used key past the cap', () => {
    const compute = jest.fn((s: string) => s.toUpperCase());
    const memo = boundedMemo(2, compute);
    memo('a');
    memo('b');
    memo('a'); // 'a' is now the most recent, so 'b' goes first
    memo('c');
    expect(compute).toHaveBeenCalledTimes(3);
    memo('a');
    expect(compute).toHaveBeenCalledTimes(3);
    memo('b');
    expect(compute).toHaveBeenCalledTimes(4);
    expect(compute).toHaveBeenLastCalledWith('b');
  });

  it('caches falsy results too', () => {
    const compute = jest.fn(() => 0);
    const memo = boundedMemo(2, compute);
    memo('');
    memo('');
    expect(compute).toHaveBeenCalledTimes(1);
  });
});
