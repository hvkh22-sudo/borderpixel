/*
 * The welcome screen's "Get started" against Expo Router's real stack (not a mocked router).
 * A normal first run is [onboarding]: Home's <Redirect href="/onboarding"/> replaces itself.
 * The promptly://onboarding link opens over Home (warm), and on a cold start the root layout's
 * initialRouteName 'index' puts Home under it, so the stack is [index, onboarding]. "Get started"
 * must leave exactly one Home either way, not [index, index] where Back shows a stale second Home.
 */
import { Redirect, router, Stack } from 'expo-router';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { useSettings } from '../../state/settings';
import { ThemeProvider } from '../../theme/ThemeProvider';
import Onboarding from '../onboarding';

jest.mock('../../services/analytics', () => ({ track: jest.fn() }));

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

/** Home as the app has it: redirect to the welcome screen until onboarding is done. */
function Home() {
  const onboardingDone = useSettings((s) => s.onboardingDone);
  if (!onboardingDone) return <Redirect href="/onboarding" />;
  return <Text testID="home">Home</Text>;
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
  afterEach(() => useSettings.getState().set({ onboardingDone: true }));

  it('first run: replaces the welcome screen with Home', async () => {
    useSettings.getState().set({ onboardingDone: false });
    const r = await renderRouter(routes, { initialUrl: '/' });
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['onboarding']);
    await fireEvent.press(screen.getByTestId('onboarding-start'));
    expect(useSettings.getState().onboardingDone).toBe(true);
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(r.getPathname()).toBe('/');
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    expect(router.canGoBack()).toBe(false);
  });

  it('promptly://onboarding link: returns to the Home under it instead of stacking a second Home', async () => {
    useSettings.getState().set({ onboardingDone: true });
    const r = await renderRouter(routes, { initialUrl: '/onboarding' });
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'onboarding']);
    await fireEvent.press(screen.getByTestId('onboarding-start'));
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(r.getPathname()).toBe('/');
    // A replace here would leave [index, index]: Back from Home would show Home again.
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    expect(router.canGoBack()).toBe(false);
  });
});
