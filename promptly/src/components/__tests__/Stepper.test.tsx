/* The adjustable Stepper exposes no unlabeled custom actions to VoiceOver (they would read the raw
 * English names "increment"/"decrement" in the Actions rotor in every language), while TalkBack
 * still gets increment/decrement, which RN maps to its scroll actions only when they are listed. */
import { fireEvent, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { Stepper } from '../Stepper';

const originalOS = Platform.OS;
const setOS = (os: 'ios' | 'android') => Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

async function renderStepper(onChange = jest.fn()) {
  await renderScreen(<Stepper label="Speed" value={1} display="1.0x" min={0.5} max={2} step={0.1} onChange={onChange} />);
  return { onChange, row: screen.getByLabelText('Speed') };
}

type Action = { name: string; label?: string };

describe.each(['ios', 'android'] as const)('Stepper on %s', (os) => {
  beforeEach(() => setOS(os));

  it('changes the value through the increment/decrement accessibility actions', async () => {
    const { onChange, row } = await renderStepper();
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onChange).toHaveBeenLastCalledWith(1.1);
    await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onChange).toHaveBeenLastCalledWith(0.9);
  });
});

it('lists no unlabeled custom actions on iOS (swipe up/down works without them)', async () => {
  setOS('ios');
  const { row } = await renderStepper();
  const actions = (row.props.accessibilityActions ?? []) as Action[];
  expect(actions.filter((a) => !a.label)).toEqual([]);
});

it('lists increment and decrement on Android so TalkBack can adjust the value', async () => {
  setOS('android');
  const { row } = await renderStepper();
  expect(((row.props.accessibilityActions ?? []) as Action[]).map((a) => a.name)).toEqual(['increment', 'decrement']);
});
