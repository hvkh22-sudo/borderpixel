import { useEffect, useState } from 'react';
import { Keyboard, Platform, type KeyboardEvent } from 'react-native';

export interface KeyboardState {
  visible: boolean;
  /** The keyboard's height in dp while it is up (`endCoordinates.height`), 0 while it is down. */
  height: number;
}

/**
 * Whether the software keyboard is up, and how tall it is. iOS sends the "will" events before its
 * animation, so the layout changes with the keyboard; Android only sends the "did" events.
 */
export function useKeyboard(): KeyboardState {
  const [state, setState] = useState<KeyboardState>(() => {
    const visible = Keyboard.isVisible();
    return { visible, height: visible ? (Keyboard.metrics()?.height ?? 0) : 0 };
  });
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e?: KeyboardEvent) =>
      setState({ visible: true, height: e?.endCoordinates?.height ?? 0 }),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setState({ visible: false, height: 0 }),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return state;
}

/** Whether the software keyboard is up (see `useKeyboard`). */
export function useKeyboardVisible(): boolean {
  return useKeyboard().visible;
}
