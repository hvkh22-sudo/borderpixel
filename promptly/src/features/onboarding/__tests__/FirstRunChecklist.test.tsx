/* Home first-run checklist layout. Three steps share one row on a phone: on a 360 dp screen a badge
   beside the label left the label about 62 px, so German labels ('Schreiben oder einfügen',
   'Exportieren') broke mid-word or ended in an ellipsis. At the default text size the badge now sits
   above a centred label that gets the full step width; above 130 % text the steps stack as rows
   (badge beside an unclamped label), as before. */
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderScreen } from '../../../app/__tests__/testUtils';
import { setLanguage } from '../../../localization/i18n';
import { FirstRunChecklist } from '../FirstRunChecklist';
import type { ChecklistView } from '../firstRun';

const mockDims = { width: 360, height: 780, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
jest.mock('../../../hooks/useAnnounce', () => ({ announce: jest.fn() }));

const VIEW: ChecklistView = { current: 'write', done: { write: false, record: false, export: false }, celebrate: false };
const STEPS = ['write', 'record', 'export'] as const;

type Styled = { props: { style?: unknown; numberOfLines?: number }; children: (Styled | string)[] };
const flat = (n: Styled) => StyleSheet.flatten(n.props.style as never) ?? {};

async function renderAt(fontScale: number) {
  Object.assign(mockDims, { fontScale });
  await renderScreen(<FirstRunChecklist view={VIEW} focused onAction={jest.fn()} onHide={jest.fn()} />);
}

/** The step's host view, its badge (first child) and its label (the Text after it). */
function parts(step: (typeof STEPS)[number]) {
  const el = screen.getByTestId(`first-run-step-${step}`) as unknown as Styled;
  const [badge, label] = el.children as [Styled, Styled];
  return { step: flat(el), badge, label, labelStyle: flat(label) };
}

beforeAll(() => setLanguage('de'));
afterAll(() => setLanguage('en'));

describe('at the default text size', () => {
  beforeEach(() => renderAt(1));

  it('keeps the three steps side by side', () => {
    expect(flat(screen.getByLabelText('Checkliste fürs erste Video') as unknown as Styled).flexDirection).toBe('row');
  });

  it.each(STEPS)('stacks the badge above a centred, full-width label (%s)', (step) => {
    const { step: s, badge, label, labelStyle } = parts(step);
    expect(s.flexDirection ?? 'column').toBe('column');
    expect(s.flex).toBe(1);
    expect(s.alignItems).toBe('center');
    expect(flat(badge).width).toBe(22);
    expect(labelStyle.textAlign).toBe('center');
    expect(labelStyle.alignSelf).toBe('stretch');
    // flex: 1 in a column would grow the label vertically, not horizontally.
    expect(labelStyle.flex).toBeUndefined();
    expect(label.props.numberOfLines).toBe(2);
  });

  it('shows the German labels unchanged', () => {
    for (const text of ['Schreiben oder einfügen', 'Aufnehmen', 'Exportieren']) expect(screen.getByText(text)).toBeTruthy();
  });
});

describe('above 130 % text', () => {
  beforeEach(() => renderAt(2));

  it('stacks the steps vertically', () => {
    expect(flat(screen.getByLabelText('Checkliste fürs erste Video') as unknown as Styled).flexDirection).toBeUndefined();
  });

  it.each(STEPS)('keeps the badge beside an unclamped label (%s)', (step) => {
    const { step: s, labelStyle, label } = parts(step);
    expect(s.flexDirection).toBe('row');
    expect(s.alignItems).toBe('center');
    // flex: 1 in a column with auto height would collapse the row.
    expect(s.flex).toBe(0);
    expect(labelStyle.flex).toBe(1);
    expect(labelStyle.textAlign).toBeUndefined();
    expect(label.props.numberOfLines).toBeUndefined();
  });
});
