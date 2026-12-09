/* The JS facade never lets native code write over a take in the recordings folder. */
const mockMux = jest.fn(async () => 'file:///cache/scratch/out.mp4');

jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({ muxAudio: (...a: unknown[]) => mockMux(...(a as [])), addListener: () => ({ remove: () => {} }), cancel: () => {} }),
}));
jest.mock('../files', () => ({
  exportsDir: () => ({ uri: 'file:///cache/exports/' }),
  isInsideRecordings: (p: string) => p.replace(/^file:\/\//, '').startsWith('/docs/recordings'),
}));

const { PromptlyMedia } = require('../nativeMedia') as typeof import('../nativeMedia');

beforeEach(() => mockMux.mockClear());

it('passes a scratch output through to native', async () => {
  await expect(PromptlyMedia.muxAudio('file:///docs/recordings/t.mp4', [], 'file:///cache/scratch/t_av.mp4').promise).resolves.toBe('file:///cache/scratch/out.mp4');
  expect(mockMux).toHaveBeenCalledTimes(1);
});

it('refuses an output inside the recordings folder without calling native', async () => {
  const job = PromptlyMedia.muxAudio('file:///cache/scratch/v.mp4', [], 'file:///docs/recordings/take_1.mp4');
  await expect(job.promise).rejects.toThrow(/recordings folder/);
  expect(() => job.cancel()).not.toThrow();
  expect(mockMux).not.toHaveBeenCalled();
});
