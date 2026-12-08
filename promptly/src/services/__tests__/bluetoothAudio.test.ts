import { PromptlyMedia } from '../nativeMedia';

let mockImpl: (() => boolean) | undefined;

jest.mock('expo', () => ({
  requireOptionalNativeModule: () => ({
    get bluetoothAudioConnected() {
      return mockImpl;
    },
  }),
}));
jest.mock('../files', () => ({ exportsDir: () => ({ uri: 'file:///cache/exports/' }) }));

describe('PromptlyMedia.bluetoothAudioConnected', () => {
  it('passes the native answer through', () => {
    mockImpl = () => true;
    expect(PromptlyMedia.bluetoothAudioConnected()).toBe(true);
    mockImpl = () => false;
    expect(PromptlyMedia.bluetoothAudioConnected()).toBe(false);
  });

  it('returns null when the build lacks the API or the check throws', () => {
    mockImpl = undefined;
    expect(PromptlyMedia.bluetoothAudioConnected()).toBeNull();
    mockImpl = () => {
      throw new Error('no audio service');
    };
    expect(PromptlyMedia.bluetoothAudioConnected()).toBeNull();
  });
});
