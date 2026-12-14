/**
 * @jest-environment node
 */
/*
 * Prepare at large text sizes (B86, audit check 7): Android 200 % (font_scale 2.0), iOS AX5 (about
 * 3.12) and a phone in landscape (844 x 390). Jest has no layout engine, so these tests pin the
 * structure that keeps every control reachable rather than measuring pixels:
 *  - every setting sits inside the scroll view, so a taller layout scrolls instead of clipping;
 *  - the only pinned control is Start, alone in the footer (the paywall's pinned area held five);
 *  - no text grows past the app's cap (MAX_FONT_SCALE), so AX5 renders like 180 %, and the footer's
 *    worst-case height (estimated from the style constants) leaves most of a landscape window to scroll.
 * Real-device screenshots at these sizes are still a CI / device check (Maestro tour).
 */
import { screen } from '@testing-library/react-native';

import { useSettings } from '../../state/settings';
import { useSpeakingRate } from '../../state/speakingRate';
import { MAX_FONT_SCALE, spacing, typography } from '../../theme/tokens';
import { createRepos, renderScreen } from './testUtils';

/** A rendered host element (what getByTestId returns); `parent` walks host elements only. */
type Host = { type: unknown; props: Record<string, unknown>; parent: Host | null; children: (Host | string)[] };

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

const SIZES = [
  ['Android 200 % (font_scale 2.0)', { fontScale: 2 }],
  ['iOS AX5 (about 3.12)', { fontScale: 3.12 }],
  ['a phone in landscape (844 x 390)', { width: 844, height: 390, fontScale: 1 }],
  ['landscape at 200 %', { width: 844, height: 390, fontScale: 2 }],
] as const;

/** The setting controls a creator needs before recording (by testID). */
const SETTINGS = ['mode-manual', 'mode-timed', 'camera-front', 'camera-back', 'countdown-0', 'countdown-3', 'prepare-safe-zone'];

function insideScroll(el: Host): boolean {
  for (let p: Host | null = el.parent; p; p = p.parent) if (p.type === 'RCTScrollView') return true;
  return false;
}

/** Host <Text> nodes that show app text (the Ionicons stand-in renders `icon:<name>`; real icons never scale). */
function appTexts(): Host[] {
  return (screen.root as unknown as { queryAll(p: (n: Host) => boolean): Host[] }).queryAll(
    (n) => n.type === 'Text' && !(typeof n.children[0] === 'string' && n.children[0].startsWith('icon:')),
  );
}

async function open(dims: Partial<typeof mockDims>) {
  Object.assign(mockDims, { width: 390, height: 844, scale: 3, fontScale: 1 }, dims);
  const s = await mockRepos.scripts.create({ title: 'T', body: 'One two three four five.' });
  mockParams.id = s.id;
  const Prepare = require('../prepare/[id]').default;
  await renderScreen(<Prepare />);
  await screen.findByTestId('prepare-start');
}

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  useSettings.getState().reset();
  useSettings.getState().hydrate({ onboardingDone: true });
  useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
  useSpeakingRate.getState().reset();
});

describe.each(SIZES)('Prepare at %s', (_name, dims) => {
  it('keeps every setting in the scroll view and Start pinned, alone, in the footer', async () => {
    await open(dims);
    for (const id of SETTINGS) expect(insideScroll(screen.getByTestId(id) as unknown as Host)).toBe(true);
    const adjustable = screen.getAllByRole('adjustable');
    expect(adjustable.length).toBeGreaterThan(0);
    expect(screen.getByRole('adjustable', { name: 'Speed' })).toBeTruthy();
    for (const el of adjustable) expect(insideScroll(el as unknown as Host)).toBe(true);
    expect(insideScroll(screen.getByRole('switch', { name: 'Mirror text' }) as unknown as Host)).toBe(true);

    const start = screen.getByTestId('prepare-start');
    expect(insideScroll(start as unknown as Host)).toBe(false);
    expect(start.props.accessibilityState).toMatchObject({ disabled: false });
    // Nothing else is pinned outside the scroll view: every other control scrolls.
    const pinned = screen
      .getAllByRole('button')
      .concat(screen.queryAllByRole('switch'), screen.queryAllByRole('radio'), screen.queryAllByRole('adjustable'))
      .filter((el) => !insideScroll(el as unknown as Host));
    expect(pinned.map((el) => el.props.testID)).toEqual(['prepare-start']);
  });

  it('caps every text at the app maximum, so the pinned footer stays small', async () => {
    await open(dims);
    const texts = appTexts();
    expect(texts.length).toBeGreaterThan(10);
    const uncapped = texts
      .filter((n) => !(typeof n.props.maxFontSizeMultiplier === 'number' && n.props.maxFontSizeMultiplier <= MAX_FONT_SCALE))
      .map((n) => n.children.join(''));
    expect(uncapped).toEqual([]);

    // Worst-case footer height from the style constants: padding, then the large button with its
    // headline label wrapped to two lines at the cap (min height 58).
    const label = Math.max(58, 2 * typography.headline.lineHeight * MAX_FONT_SCALE);
    const footer = 2 * spacing.lg + label;
    expect(footer).toBeLessThan(mockDims.height / 3);
  });
});
