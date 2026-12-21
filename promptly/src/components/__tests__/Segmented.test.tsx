/* Prepare's mode control has three flex:1 segments, and the Voice one carries a "PRO" badge for free
 * users. With the badge beside the label in a row, the label lost ~25 px of an already ~77 px segment
 * on a 360 dp phone: German "Stimm-Tracking" was ellipsized on iOS and shrunk to ~6 sp on Android.
 * The badge now sits under the label, so the label keeps the segment's full width. */
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { Segmented } from '../Segmented';

type Mode = 'manual' | 'timed' | 'voice';
type Node = ReturnType<typeof screen.getByText>;

function renderModes(voiceLabel = 'Stimm-Tracking', badge: string | undefined = 'PRO') {
  return renderScreen(
    <Segmented<Mode>
      accessibilityLabel="Mode"
      value="manual"
      onChange={jest.fn()}
      options={[
        { value: 'manual', label: 'Manuell', testID: 'mode-manual' },
        { value: 'timed', label: 'Zeitgesteuert', testID: 'mode-timed' },
        { value: 'voice', label: voiceLabel, badge, testID: 'mode-voice' },
      ]}
    />,
  );
}

const flat = (node: Node) => StyleSheet.flatten(node.props.style) ?? {};

/** The host views from `node` up to the root, nearest first. */
function hostAncestors(node: Node): Node[] {
  const out: Node[] = [];
  for (let n = node.parent; n; n = n.parent) if (typeof n.type === 'string') out.push(n);
  return out;
}

function nearestCommonHost(a: Node, b: Node): Node {
  const bUp = new Set(hostAncestors(b));
  const common = hostAncestors(a).find((n) => bUp.has(n));
  if (!common) throw new Error('no common host ancestor');
  return common;
}

describe('Segmented badge layout', () => {
  it('does not take the badge width out of the label row', async () => {
    await renderModes();
    const label = screen.getByText('Stimm-Tracking');
    const badge = screen.getByText('PRO');
    const container = nearestCommonHost(label, badge);
    const badgeStyle = flat(badge);
    // Either the badge is stacked with the label (column), or it floats out of the flow.
    const stacked = (flat(container).flexDirection ?? 'column') === 'column';
    expect(stacked || badgeStyle.position === 'absolute').toBe(true);
    // The label may use the whole segment width.
    expect(flat(label).flexShrink ?? 0).toBe(0);
  });

  it('keeps unbadged segments at the standard 44pt minimum height', async () => {
    await renderModes();
    expect(flat(screen.getByTestId('mode-manual')).minHeight).toBe(44);
  });
});

describe('Segmented label wrapping', () => {
  it('lets a hyphenated compound wrap at its hyphen instead of shrinking it to fit one line', async () => {
    await renderModes();
    const label = screen.getByText('Stimm-Tracking');
    expect(label.props.numberOfLines).toBe(2);
    expect(label.props.adjustsFontSizeToFit).toBe(true);
  });

  it('still keeps a single unbroken word on one line ("Syste/m" never happens)', async () => {
    await renderModes();
    expect(screen.getByText('Zeitgesteuert').props.numberOfLines).toBe(1);
    expect(screen.getByText('Manuell').props.numberOfLines).toBe(1);
  });

  it('wraps multi-word labels over two lines', async () => {
    await renderModes('Seguimiento de voz');
    expect(screen.getByText('Seguimiento de voz').props.numberOfLines).toBe(2);
  });
});
