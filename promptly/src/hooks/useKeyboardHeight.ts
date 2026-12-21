import { useKeyboard } from './useKeyboardVisible';

/** Height of the software keyboard while it is up, 0 while it is down (see `useKeyboard`). */
export function useKeyboardHeight(): number {
  return useKeyboard().height;
}
