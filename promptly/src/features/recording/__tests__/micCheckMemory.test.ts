import { EMPTY_MIC_MEMORY, latestMicResult, micResultsByRecency, parseMicMemory, rememberMicResult } from '../micCheckMemory';

describe('mic check memory', () => {
  it('keeps the last result for each input kind', () => {
    let m = rememberMicResult(EMPTY_MIC_MEMORY, 'builtIn', 'quiet', 1000);
    m = rememberMicResult(m, 'bluetooth', 'silent', 2000);
    m = rememberMicResult(m, 'builtIn', 'good', 3000);
    expect(m.byInput).toEqual({
      builtIn: { verdict: 'good', at: 3000 },
      bluetooth: { verdict: 'silent', at: 2000 },
    });
  });

  it('lists results newest first and finds the latest', () => {
    let m = rememberMicResult(EMPTY_MIC_MEMORY, 'wired', 'clipping', 1000);
    m = rememberMicResult(m, 'usb', 'good', 5000);
    m = rememberMicResult(m, 'builtIn', 'quiet', 3000);
    expect(micResultsByRecency(m).map((r) => r.input)).toEqual(['usb', 'builtIn', 'wired']);
    expect(latestMicResult(m)).toEqual({ input: 'usb', verdict: 'good', at: 5000 });
    expect(latestMicResult(EMPTY_MIC_MEMORY)).toBeNull();
  });

  it('round-trips through JSON (the kv store)', () => {
    const m = rememberMicResult(rememberMicResult(EMPTY_MIC_MEMORY, 'builtIn', 'good', 1), 'bluetooth', 'quiet', 2);
    expect(parseMicMemory(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('drops malformed stored data instead of throwing', () => {
    expect(parseMicMemory(null)).toEqual(EMPTY_MIC_MEMORY);
    expect(parseMicMemory('x')).toEqual(EMPTY_MIC_MEMORY);
    expect(parseMicMemory({ version: 1, byInput: [] })).toEqual(EMPTY_MIC_MEMORY);
    expect(
      parseMicMemory({
        version: 1,
        byInput: {
          builtIn: { verdict: 'good', at: 5 },
          bluetooth: { verdict: 'loud', at: 5 }, // unknown verdict
          wired: { verdict: 'good', at: 'yesterday' }, // bad time
          headphones: { verdict: 'good', at: 5 }, // unknown input kind
          usb: null,
        },
      }),
    ).toEqual({ version: 1, byInput: { builtIn: { verdict: 'good', at: 5 } } });
  });

  it('stores no device names: only the kind of input', () => {
    const m = rememberMicResult(EMPTY_MIC_MEMORY, 'bluetooth', 'good', 1);
    expect(JSON.stringify(m)).not.toMatch(/AirPods|name/i);
  });
});
