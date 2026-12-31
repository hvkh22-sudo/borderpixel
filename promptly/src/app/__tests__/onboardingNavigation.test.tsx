/*
 * The welcome screen's "Get started" against Expo Router's real stack (not a mocked router).
 * On a first run Home draws the welcome screen itself: the stack is [index] from the first frame.
 * The camfident://onboarding link opens over Home (warm), and on a cold start the root layout's
 * initialRouteName 'index' puts Home under it, so the stack is [index, onboarding]. "Get started"
 * must leave exactly one Home either way, not [index, index] where Back shows a stale second Home.
 */
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { AccessibilityInfo } from 'react-native';

import { useSettings } from '../../state/settings';
import { ThemeProvider } from '../../theme/ThemeProvider';
import Home from '../index';
import Onboarding from '../onboarding';
import { createRepos } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

const routes = {
  _layout: { default: Layout, unstable_settings: { initialRouteName: 'index' } },
  index: Home,
  onboarding: Onboarding,
};

type NavState = { routes: { name: string; state?: NavState }[] };
/** Route names of the app's Stack (the router state wraps it in a '__root' route). */
const stackRouteNames = (state: NavState | undefined) => state?.routes[0]?.state?.routes.map((r) => r.name);

describe('Onboarding "Get started" (real router)', () => {
  beforeEach(async () => {
    mockRepos = await createRepos();
  });
  afterEach(() => useSettings.getState().set({ onboardingDone: true }));

  it('first run: the welcome screen gives way to Home in place', async () => {
    useSettings.getState().set({ onboardingDone: false });
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
    const r = await renderRouter(routes, { initialUrl: '/' });
    // [index], not [onboarding]: no navigation has to land before something shows (blank start on CI).
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    await fireEvent.press(screen.getByTestId('onboarding-start'));
    expect(useSettings.getState().onboardingDone).toBe(true);
    expect(screen.getByTestId('home-create')).toBeTruthy();
    expect(r.getPathname()).toBe('/');
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    expect(router.canGoBack()).toBe(false);
    // A screen reader moves to Home's title, once: the button it was on is gone.
    // renderRouter turns on fake timers.
    await act(async () => jest.advanceTimersByTime(400));
    expect(focus.mock.calls.map((c) => c[1])).toEqual(['focus']);
    focus.mockRestore();
  });

  it('camfident://onboarding link: returns to the Home under it instead of stacking a second Home', async () => {
    useSettings.getState().set({ onboardingDone: true });
    const r = await renderRouter(routes, { initialUrl: '/onboarding' });
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'onboarding']);
    await fireEvent.press(screen.getByTestId('onboarding-start'));
    expect(screen.getByTestId('home-create')).toBeTruthy();
    expect(r.getPathname()).toBe('/');
    // A replace here would leave [index, index]: Back from Home would show Home again.
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    expect(router.canGoBack()).toBe(false);
  });
});
