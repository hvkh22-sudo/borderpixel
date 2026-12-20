/*
 * The not-found screen's Home button against Expo Router's real stack (not a mocked router).
 * The root layout sets initialRouteName 'index', so a cold-start unknown link opens as
 * [index, +not-found]. "Go home" must return to that Home, leaving one screen with nothing to go
 * Back to (Android Back then leaves the app), not push or replace in a second Home.
 * Expo Router's Stack ships untranspiled 'standard-navigation', hence its entry in package.json's
 * jest.transformIgnorePatterns.
 */
import { router, Stack } from 'expo-router';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Pressable, Text } from 'react-native';

import { ThemeProvider } from '../../theme/ThemeProvider';
import NotFound from '../+not-found';

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

const routes = {
  _layout: { default: Layout, unstable_settings: { initialRouteName: 'index' } },
  index: () => <Text testID="home">Home</Text>,
  'scripts/[id]': () => (
    <Pressable accessibilityRole="button" testID="open-dead-link" onPress={() => router.push('/does-not-exist')}>
      <Text>Open</Text>
    </Pressable>
  ),
  '+not-found': NotFound,
};

type NavState = { routes: { name: string; state?: NavState }[] };
/** Route names of the app's Stack (the router state wraps it in a '__root' route). */
const stackRouteNames = (state: NavState | undefined) => state?.routes[0]?.state?.routes.map((r) => r.name);

describe('+not-found Home button (real router)', () => {
  it('cold start: returns to the Home under the dead link, leaving nothing to go Back to', async () => {
    const r = await renderRouter(routes, { initialUrl: '/does-not-exist' });
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', '+not-found']);
    await fireEvent.press(screen.getByTestId('notfound-home'));
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(r.getPathname()).toBe('/');
    // A replace here would leave [index, index]: Back from Home would show Home again.
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    expect(router.canGoBack()).toBe(false);
  });

  it('warm link: drops the screens the link was opened over instead of stacking Home on them', async () => {
    const r = await renderRouter(routes, { initialUrl: '/scripts/s1' });
    await fireEvent.press(screen.getByTestId('open-dead-link'));
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'scripts/[id]', '+not-found']);
    await fireEvent.press(screen.getByTestId('notfound-home'));
    expect(screen.getByTestId('home')).toBeTruthy();
    expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
    expect(router.canGoBack()).toBe(false);
  });
});
