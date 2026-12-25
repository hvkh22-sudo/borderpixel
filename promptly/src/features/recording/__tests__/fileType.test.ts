import { takeFileType, videoShareType } from '../fileType';

describe('takeFileType', () => {
  it('records .mov on iOS and .mp4 on Android', () => {
    expect(takeFileType('ios')).toBe('mov');
    expect(takeFileType('android')).toBe('mp4');
  });
});

describe('videoShareType', () => {
  it('declares a .mov take as QuickTime, so the shared copy is not renamed to .mp4', () => {
    expect(videoShareType('file:///docs/recordings/take_1.mov')).toEqual({ mimeType: 'video/quicktime', UTI: 'com.apple.quicktime-movie' });
    expect(videoShareType('file:///docs/recordings/take_1.MOV')).toEqual({ mimeType: 'video/quicktime', UTI: 'com.apple.quicktime-movie' });
  });

  it('declares everything else (Android takes, captioned exports, merged takes) as MP4', () => {
    for (const uri of ['file:///docs/take_1.mp4', 'file:///cache/exports/captioned_1.mp4', 'file:///docs/take_1_av.mp4']) {
      expect(videoShareType(uri)).toEqual({ mimeType: 'video/mp4', UTI: 'public.mpeg-4' });
    }
  });
});
