/*
 * "Delete all my data" against Expo Router's real stack (not a mocked router).
 * Privacy is pushed over Settings over Home: [index, settings/index, settings/privacy].
 * After the wipe the app must return to that Home with nothing to go Back to. A replace would
 * leave [index, settings/index, index], and Back from the new Home would show Settings and then
 * the old Home, which can still list the deleted scripts.
 */
import { router, Stack } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Alert, Pressable, Text } from 'react-native';

import { ThemeProvider } from '../../theme/ThemeProvider';
import Privacy from '../settings/privacy';

const mockRepos = {
  recordings: { list: jest.fn(async () => []), remove: jest.fn(async () => {}) },
  scripts: { list: jest.fn(async () => []), remove: jest.fn(async () => {}), purgeDeleted: jest.fn(async () => {}) },
  folders: { clearAll: jest.fn(async () => {}) },
  kv: { clearAllExcept: jest.fn(async () => {}), get: jest.fn(async (_k: string, d: unknown) => d), set: jest.fn(async () => {}) },
};
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({ wipeLocalFiles: () => 0, deleteRecordingFile: jest.fn() }));
jest.mock('../../services/purchases', () => ({ purchasesAvailable: () => false, appUserId: async () => null }));

function Layout() {
  return (
    <ThemeProvider>
      <Stack />
    </ThemeProvider>
  );
}

const routes = {
  _layout: { default: Layout, unstable_settings: { initialRouteName: 'index' } },
  index: () => (
    <Pressable accessibilityRole="button" testID="open-settings" onPress={() => router.push('/settings')}>
      <Text testID="home">Home</Text>
    </Pressable>
  ),
  'settings/index': () => (
    <Pressable accessibilityRole="button" testID="open-privacy" onPress={() => router.push('/settings/privacy')}>
      <Text>Settings</Text>
    </Pressable>
  ),
  'settings/privacy': Privacy,
};

type NavState = { routes: { name: string; state?: NavState }[] };
/** Route names of the app's Stack (the router state wraps it in a '__root' route). */
const stackRouteNames = (state: NavState | undefined) => state?.routes[0]?.state?.routes.map((r) => r.name);

it('returns to the Home under Settings after deleting everything, leaving nothing to go Back to', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const r = await renderRouter(routes, { initialUrl: '/' });
  await fireEvent.press(screen.getByTestId('open-settings'));
  await fireEvent.press(screen.getByTestId('open-privacy'));
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index', 'settings/index', 'settings/privacy']);

  await fireEvent.press(screen.getByLabelText('Delete all my data'));
  const buttons = alert.mock.calls[0]![2] as { style?: string; onPress?: () => Promise<void> }[];
  await act(async () => buttons.find((b) => b.style === 'destructive')!.onPress!());

  expect(alert).toHaveBeenLastCalledWith('All data deleted');
  expect(mockRepos.folders.clearAll).toHaveBeenCalled();
  expect(screen.getByTestId('home')).toBeTruthy();
  expect(r.getPathname()).toBe('/');
  expect(stackRouteNames(r.getRouterState() as NavState | undefined)).toEqual(['index']);
  expect(router.canGoBack()).toBe(false);
});
