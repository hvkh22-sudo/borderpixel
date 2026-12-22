/* Paywall legal links in long locales. The Terms and Privacy ghost buttons sit side by side in a
   centered row. In French ('Conditions d’utilisation', 'Politique de confidentialité') the pair needs
   about 430-455 px against a ~312 px row on a 360-375 dp phone, so a row that cannot wrap runs off
   both screen edges. The row must wrap onto a second line instead, in both places the purchase area
   renders: pinned below the plans, and inline in the scroll view (large text, short windows). */
import { screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { setLanguage } from '../../localization/i18n';
import { useAccess } from '../../state/access';

const mockDims = { width: 360, height: 780, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
const mockFetchPackages = jest.fn();
jest.mock('../../services/purchases', () => ({ fetchPackages: () => mockFetchPackages(), purchase: jest.fn(), restore: jest.fn() }));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../../services/diagnosticsLog', () => ({ logDiagnostic: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));

const Paywall = require('../paywall').default;

type Host = { type: unknown; props: Record<string, unknown>; parent: Host | null };
const insideScroll = (el: Host): boolean => {
  for (let p: Host | null = el.parent; p; p = p.parent) if (p.type === 'RCTScrollView') return true;
  return false;
};

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.getState().setAccess(FREE_ACCESS);
  setLanguage('fr');
  mockFetchPackages.mockResolvedValue({ monthly: { identifier: 'm', product: { priceString: '4,99 €', price: 4.99 } }, annual: null, lifetime: null });
});

afterEach(() => setLanguage('en'));

describe('Paywall legal links wrap in long locales', () => {
  it.each([
    { where: 'pinned footer', dims: { fontScale: 1, height: 780 }, inline: false },
    { where: 'inline purchase area', dims: { fontScale: 3, height: 780 }, inline: true },
  ])('wraps Terms and Privacy onto two lines in the $where (French)', async ({ dims, inline }) => {
    Object.assign(mockDims, { width: 360, height: 780, scale: 3, fontScale: 1 }, dims);
    await renderScreen(<Paywall />);
    await screen.findByTestId('paywall-terms');
    expect(screen.getByText('Conditions d’utilisation')).toBeTruthy();
    expect(screen.getByText('Politique de confidentialité')).toBeTruthy();

    const links = screen.getByTestId('paywall-links');
    expect(insideScroll(links as unknown as Host)).toBe(inline);
    const style = StyleSheet.flatten(links.props.style);
    expect(style).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' });
    expect(style.rowGap).toBeGreaterThan(0);
  });
});
