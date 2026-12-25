import { useMemo } from 'react';
import { VisionCamera, type CameraVideoOutput, type VideoOutputOptions } from 'react-native-vision-camera';

/**
 * As VisionCamera's useVideoOutput, plus a new output for every `cameraKey`. A remounted <Camera>
 * opens a new session, and an output attached to a second session can crash the app when the first
 * one is freed (react-native-vision-camera issue 4156).
 */
export function useTakeVideoOutput(
  cameraKey: number,
  { targetResolution, enableAudio, fileType }: Pick<VideoOutputOptions, 'targetResolution' | 'enableAudio' | 'fileType'>,
): CameraVideoOutput {
  return useMemo(
    () => VisionCamera.createVideoOutput({ targetResolution, enableAudio, fileType }),
    // cameraKey is not read above: it is here to build a new output.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cameraKey, targetResolution, enableAudio, fileType],
  );
}
