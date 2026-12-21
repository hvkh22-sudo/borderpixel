import { useSyncExternalStore } from 'react';
import { Dimensions } from 'react-native';

export type ScreenOrientation = 'portrait' | 'landscape';

/** Landscape only when wider than tall; a square (or unknown 0 x 0) screen counts as upright. */
export function screenOrientation(width: number, height: number): ScreenOrientation {
  return width > height ? 'landscape' : 'portrait';
}

const current = (): ScreenOrientation => {
  const { width, height } = Dimensions.get('screen');
  return screenOrientation(width, height);
};

/**
 * How the device / interface is turned, from the SCREEN dimensions. Unlike useWindowDimensions
 * (the app's window), the screen follows the display rotation on Android and the interface
 * orientation on iOS / iPad even in split-screen or split view, where the window can be wider
 * than tall on an upright device. The camera's recorded orientation follows the same rotation
 * (VisionCamera orientationSource 'interface'), so use this for anything about the recorded frame
 * and the window shape for layout.
 */
export function useScreenOrientation(): ScreenOrientation {
  // useSyncExternalStore re-reads the snapshot after subscribing, so a rotation between the first
  // render and the subscription is not missed.
  return useSyncExternalStore(subscribe, current);
}

function subscribe(onChange: () => void): () => void {
  const subscription = Dimensions.addEventListener('change', onChange);
  return () => subscription.remove();
}
