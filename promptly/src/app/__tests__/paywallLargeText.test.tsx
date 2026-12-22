/* Paywall at large text sizes (B86, audit check 7). The purchase area (Subscribe, Restore, the
   price and renewal terms, Terms and Privacy) is pinned under the plans at normal sizes. At AX5 /
   200 % text, or in a short landscape window, a pinned area would cover about half the screen and
   leave the plans a sliver, so it moves into the scroll view, right after the plans: everything
   stays reachable, and the terms stay next to the purchase button (Guideline 3.1.2). */
import { screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';
import { FREE_ACCESS } from '../../features/monetization/entitlements';
import { useAccess } from '../../state/access';

/** A rendered host element (what getByTestId returns); `parent` walks host elements only. */
type Host = { type: unknown; props: Record<string, unknown>; parent: Host | null };

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
const mockFetchPackages = jest.fn();
jest.mock('../../services/purchases', () => ({ fetchPackages: () => mockFetchPackages(), purchase: jest.fn(), restore: jest.fn() }));
jest.mock('../../services/deviceSupport', () => ({ support: { burnIn: () => ({ ok: false }), voiceFollow: () => ({ ok: true }) } }));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../../services/diagnosticsLog', () => ({ logDiagnostic: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));

const Paywall = require('../paywall').default;
const PURCHASE_AREA = ['paywall-subscribe', 'paywall-restore', 'paywall-legal', 'paywall-terms', 'paywall-privacy'];

/** Whether a host ancestor is the scroll view (RNTL's `parent` walks host elements only). */
function insideScroll(el: Host): boolean {
  for (let p: Host | null = el.parent; p; p = p.parent) if (p.type === 'RCTScrollView') return true;
  return false;
}

type JsonNode = { props: Record<string, unknown>; children: (JsonNode | string)[] | null };
/** testIDs of the rendered tree in document (reading) order. */
function testIdsInOrder(n: JsonNode | string | null): string[] {
  if (!n || typeof n === 'string') return [];
  const own = typeof n.props.testID === 'string' ? [n.props.testID] : [];
  return [...own, ...(n.children ?? []).flatMap(testIdsInOrder)];
}

async function open(dims: Partial<typeof mockDims>) {
  Object.assign(mockDims, { width: 390, height: 844, scale: 3, fontScale: 1 }, dims);
  mockFetchPackages.mockResolvedValue({
    monthly: { identifier: 'm', product: { priceString: '$4.99', price: 4.99 } },
    annual: { identifier: 'a', product: { priceString: '$29.99', price: 29.99, pricePerMonthString: '$2.50' } },
    lifetime: null,
  });
  await renderScreen(<Paywall />);
  await screen.findByLabelText('Monthly, $4.99/month');
}

beforeEach(() => {
  jest.clearAllMocks();
  useAccess.getState().setAccess(FREE_ACCESS);
});

it('pins the purchase area below the plans at the default text size', async () => {
  await open({ fontScale: 1 });
  for (const id of PURCHASE_AREA) expect(insideScroll(screen.getByTestId(id))).toBe(false);
});

it('pins it at a moderately larger text size (130 %)', async () => {
  await open({ fontScale: 1.3 });
  expect(insideScroll(screen.getByTestId('paywall-subscribe'))).toBe(false);
});

it.each([
  ['Android 200 % (font_scale 2.0)', { fontScale: 2 }],
  ['iOS AX5 (about 3.1, capped by the app at 1.8)', { fontScale: 3.12 }],
  ['a phone in landscape at the default size', { width: 844, height: 390, fontScale: 1 }],
])('scrolls it with the plans at %s, after the plans and with the terms by the button', async (_name, dims) => {
  await open(dims);
  for (const id of PURCHASE_AREA) expect(insideScroll(screen.getByTestId(id))).toBe(true);
  // Order inside the scroll view: plans, then Subscribe, then the price and renewal terms.
  const ids = testIdsInOrder(screen.toJSON() as unknown as JsonNode);
  expect(ids.indexOf('paywall-subscribe')).toBeGreaterThan(ids.indexOf('paywall-title'));
  expect(ids.indexOf('paywall-legal')).toBeGreaterThan(ids.indexOf('paywall-subscribe'));
});
