/**
 * Media self-test service with the native module and files faked: the right outputs pass, and each
 * broken native behaviour (lost audio, wrong timing, camera audio left in, a native error) fails
 * the matching check without stopping the rest.
 */
import { runMediaSelfTest } from '../mediaSelfTest';

const mockFiles = new Map<string, Uint8Array | string>();
let mockOs = 'android';
const mockInfo: Record<string, { width: number; height: number; durationMs: number; rotation: number; hasAudio: boolean }> = {};
/** Beep onsets (ms) "heard" in each output file's audio, by file name. */
let mockBeeps: Record<string, number[]> = {};
let mockBurnInError: Error | null = null;
let mockSimulator = false;

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockOs;
    },
  },
}));
jest.mock('expo-asset', () => ({
  Asset: {
    fromModule: (id: unknown) => ({
      localUri: `file:///bundle/${String(id)}`,
      downloadAsync: async () => {},
    }),
  },
}));
jest.mock('../../../assets/selftest/clip.mp4', () => 'clip', { virtual: true });
jest.mock('../../../assets/selftest/beep.wav', () => 'beep', { virtual: true });
jest.mock('expo-file-system', () => {
  class Directory {
    uri: string;
    constructor(base: { uri: string } | string, name?: string) {
      const b = typeof base === 'string' ? base : base.uri;
      this.uri = name ? `${b.replace(/\/$/, '')}/${name}` : b;
    }
    get exists() {
      return true;
    }
    create() {}
  }
  class File {
    uri: string;
    constructor(base: { uri: string } | string, name?: string) {
      const b = typeof base === 'string' ? base : base.uri;
      this.uri = name ? `${b.replace(/\/$/, '')}/${name}` : b;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    write(content: string | Uint8Array) {
      mockFiles.set(this.uri, content);
    }
    writeSync(content: string | Uint8Array) {
      mockFiles.set(this.uri, content);
    }
    async copy(dest: File) {
      mockFiles.set(dest.uri, mockFiles.get(this.uri) ?? 'copied');
    }
    open() {
      const data = mockFiles.get(this.uri) as Uint8Array;
      return {
        offset: 0,
        size: data.length,
        async readBytes(n: number) {
          const out = data.slice(this.offset, this.offset + n);
          this.offset += out.length;
          return out;
        },
        close() {},
      };
    }
  }
  return { Directory, File, FileMode: { ReadOnly: 'r' }, Paths: { cache: new Directory('file:///cache') } };
});

const mockName = (uri: string) => uri.split('/').pop()!;

function mockWavWithBeeps(onsets: number[], totalMs = 2000, sampleRate = 16000): Uint8Array {
  const { wavHeader } = jest.requireActual('../../features/captions/longTake');
  const n = Math.round((totalMs * sampleRate) / 1000);
  const bytes = new Uint8Array(44 + n * 2);
  bytes.set(wavHeader(n * 2, sampleRate), 0);
  const v = new DataView(bytes.buffer, 44);
  for (let i = 0; i < n; i++) {
    const t = (i * 1000) / sampleRate;
    if (onsets.some((o) => t >= o && t < o + 100)) v.setInt16(i * 2, Math.round(16000 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate)), true);
  }
  return bytes;
}

jest.mock('../nativeMedia', () => ({
  PromptlyMedia: {
    isAvailable: () => true,
    isSimulator: () => mockSimulator,
    getVideoInfo: jest.fn(async (uri: string) => mockInfo[uri.split('/').pop()!] ?? { width: 0, height: 0, durationMs: 0, rotation: 0, hasAudio: false }),
    burnInCaptions: jest.fn(() => ({
      id: 'j1',
      cancel() {},
      promise: mockBurnInError ? Promise.reject(mockBurnInError) : (mockFiles.set('file:///cache/exports/captioned_1.mp4', 'video'), Promise.resolve('file:///cache/exports/captioned_1.mp4')),
    })),
    muxAudio: jest.fn((video: string, segments: unknown[], out: string) => {
      mockFiles.set(out, 'video');
      return { id: 'j2', cancel() {}, promise: Promise.resolve(out) };
    }),
    extractAudioToWav: jest.fn(async (uri: string) => {
      const wav = `file:///cache/exports/${mockName(uri)}.wav`;
      mockFiles.set(wav, mockWavWithBeeps(mockBeeps[mockName(uri)] ?? []));
      return { uri: wav, sampleRate: 16000, durationMs: 2000 };
    }),
  },
}));

const good = { width: 360, height: 640, durationMs: 2000, rotation: 0, hasAudio: true };

beforeEach(() => {
  mockFiles.clear();
  mockOs = 'android';
  mockBurnInError = null;
  mockSimulator = false;
  mockInfo['clip.mp4'] = good;
  mockInfo['burnin.mp4'] = { ...good, durationMs: 2010 };
  mockInfo['mux.mp4'] = { ...good, durationMs: 2000 };
  mockBeeps = { 'burnin.mp4': [1000], 'mux.mp4': [700] };
});

const byId = (checks: { id: string; ok: boolean; detail: string }[]) => Object.fromEntries(checks.map((c) => [c.id, c]));

describe('runMediaSelfTest', () => {
  it('passes every check when the natives behave (Android, with audio timing)', async () => {
    const r = await runMediaSelfTest();
    expect(r.checks.map((c) => c.id)).toEqual([
      'input',
      'burnIn',
      'burnInSize',
      'burnInDuration',
      'burnInAudio',
      'burnInAudioTiming',
      'mux',
      'muxDuration',
      'muxAudio',
      'muxAudioTiming',
      'muxOldAudioRemoved',
    ]);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    expect(r.text.split('\n')[0]).toBe('media self-test (android): PASS');
    // Fixed names for CI to pull, and the decoded WAVs are cleaned up.
    expect(mockFiles.has('file:///cache/selftest/burnin.mp4')).toBe(true);
    expect(mockFiles.has('file:///cache/selftest/mux.mp4')).toBe(true);
    expect(mockFiles.get('file:///cache/selftest/report.txt')).toBe(r.text);
    expect([...mockFiles.keys()].filter((k) => k.endsWith('.wav') && k.includes('/exports/'))).toEqual([]);
    expect(mockFiles.has('file:///cache/exports/captioned_1.mp4')).toBe(false);
  });

  it('leaves the running step in the report, so a native crash mid-step is still traceable', async () => {
    const seen: Record<string, string> = {};
    await runMediaSelfTest((step) => {
      seen[step] = String(mockFiles.get('file:///cache/selftest/report.txt'));
    });
    expect(seen.burnIn).toMatch(/PASS input:.*\n\(running: burnIn\)$/s);
    expect(seen.mux).toMatch(/PASS burnIn: finished.*\n\(running: mux\)$/s);
  });

  it('places the beep WAV at the offset the timing check expects', async () => {
    const { PromptlyMedia } = jest.requireMock('../nativeMedia');
    await runMediaSelfTest();
    expect(PromptlyMedia.muxAudio).toHaveBeenCalledWith('file:///cache/selftest/clip.mp4', [{ uri: 'file:///cache/selftest/beep.wav', offsetMs: 500 }], 'file:///cache/selftest/mux.mp4');
  });

  it('skips audio decoding on iOS (no extractor there)', async () => {
    mockOs = 'ios';
    const r = await runMediaSelfTest();
    const ids = r.checks.map((c) => c.id);
    expect(ids).not.toContain('burnInAudioTiming');
    expect(ids).not.toContain('muxAudioTiming');
    expect(r.checks.every((c) => c.ok)).toBe(true);
  });

  it('skips the burn-in on the iOS Simulator and still checks the mux', async () => {
    mockOs = 'ios';
    mockSimulator = true;
    const { PromptlyMedia } = jest.requireMock('../nativeMedia');
    PromptlyMedia.burnInCaptions.mockClear();
    const r = await runMediaSelfTest();
    expect(PromptlyMedia.burnInCaptions).not.toHaveBeenCalled();
    expect(r.checks.map((c) => c.id)).toEqual(['input', 'burnIn', 'mux', 'muxDuration', 'muxAudio']);
    expect(r.text).toMatch(/^media self-test \(ios\): PASS\n/);
    expect(r.text).toContain('SKIP burnIn: iOS Simulator');
    expect(mockFiles.has('file:///cache/selftest/burnin.mp4')).toBe(false);
  });

  it('fails when burn-in drops the sound', async () => {
    mockInfo['burnin.mp4'] = { ...good, hasAudio: false };
    const c = byId((await runMediaSelfTest()).checks);
    expect(c.burnInAudio!.ok).toBe(false);
    expect(c.burnInAudioTiming).toBeUndefined();
    expect(c.mux!.ok).toBe(true);
  });

  it('fails when merged sound is late or the camera sound is left in', async () => {
    mockBeeps['mux.mp4'] = [1000, 760];
    const c = byId((await runMediaSelfTest()).checks);
    expect(c.muxAudioTiming).toMatchObject({ ok: false });
    expect(c.muxAudioTiming!.detail).toContain('+60 ms');
    expect(c.muxOldAudioRemoved!.ok).toBe(false);
  });

  it('reports a native burn-in error and still runs the mux', async () => {
    mockBurnInError = new Error('Transformer failed: codec');
    const r = await runMediaSelfTest();
    const c = byId(r.checks);
    expect(c.burnIn).toEqual({ id: 'burnIn', ok: false, detail: 'Transformer failed: codec' });
    expect(c.mux!.ok).toBe(true);
    expect(r.text.split('\n')[0]).toBe('media self-test (android): FAIL 1');
  });

  it('fails the input check when the fixture is wrong', async () => {
    mockInfo['clip.mp4'] = { ...good, hasAudio: false };
    const r = await runMediaSelfTest();
    // The input check fails but the native steps still run: a bad fixture read is itself a finding.
    expect(byId(r.checks).input!.ok).toBe(false);
  });
});
