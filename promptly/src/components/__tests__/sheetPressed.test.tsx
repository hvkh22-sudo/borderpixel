/* Sheet rows (actions and Cancel) show pressed feedback in both themes. They swapped to
 * `surfaceRaised` when pressed, but the panel is `surface` and in Light both are white, so a press
 * on a sheet row (Delete included) changed nothing on screen. They now dim like ListRow does. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { useSettings } from '../../state/settings';
import { Sheet, SheetActions } from '../Sheet';

type Host = ReturnType<typeof screen.getByTestId>;

const styleOf = (node: Host) => (StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>) ?? {}) as ViewStyle;

/** What the row looks like on screen: the colour behind it (its own, or the nearest ancestor's) and its opacity. */
const look = (row: Host) => {
  let backgroundColor: unknown;
  for (let el: Host | null = row; el && backgroundColor === undefined; el = el.parent) backgroundColor = styleOf(el).backgroundColor;
  return { backgroundColor, opacity: styleOf(row).opacity ?? 1 };
};

/** Holds a finger on the row (the Pressable's responder grant) and returns its style while pressed. */
async function pressedLook(testID: string) {
  const row = screen.getByTestId(testID);
  await fireEvent(row, 'responderGrant', { nativeEvent: { touches: [], changedTouches: [], pageX: 0, pageY: 0, locationX: 0, locationY: 0, timestamp: 0 }, persist: () => undefined, currentTarget: { measure: () => undefined } });
  await act(async () => {
    jest.advanceTimersByTime(200);
  });
  return look(screen.getByTestId(testID));
}

describe.each(['light', 'dark'] as const)('Sheet rows in %s appearance', (appearance) => {
  beforeEach(() => {
    jest.useFakeTimers();
    useSettings.getState().set({ appearance });
  });
  afterEach(() => jest.useRealTimers());

  it.each(['sheet-delete', 'sheet-cancel'])('%s looks different while pressed', async (testID) => {
    await renderScreen(
      <Sheet visible onClose={() => undefined} title="Take">
        <SheetActions actions={[{ label: 'Delete', icon: 'trash-outline', destructive: true, onPress: () => undefined, testID: 'sheet-delete' }]} onCancel={() => undefined} />
      </Sheet>,
    );
    const idle = look(screen.getByTestId(testID));
    const pressed = await pressedLook(testID);
    expect(pressed).not.toEqual(idle);
    // The press must not lose the row: it stays readable on the panel.
    expect(pressed.opacity).toBeGreaterThan(0.5);
  });
});
