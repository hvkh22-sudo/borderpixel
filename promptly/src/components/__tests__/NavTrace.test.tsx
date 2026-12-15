/* B62 navigation trace component: logs app state, link segments and root route changes, nothing else. */
import { act, render } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

import { NavTrace } from '../NavTrace';

let mockState: { routes: { name: string; params?: object }[] } | undefined;
jest.mock('expo-router', () => ({ useRootNavigationState: () => mockState }));

describe('NavTrace', () => {
  let info: jest.SpyInstance;
  let urlHandler: ((e: { url: string }) => void) | undefined;
  let appHandler: ((s: string) => void) | undefined;

  beforeEach(() => {
    info = jest.spyOn(console, 'info').mockImplementation(() => {});
    jest.spyOn(Linking, 'addEventListener').mockImplementation(((_t: string, h: (e: { url: string }) => void) => {
      urlHandler = h;
      return { remove: jest.fn() };
    }) as unknown as typeof Linking.addEventListener);
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, h: (s: string) => void) => {
      appHandler = h;
      return { remove: jest.fn() };
    }) as unknown as typeof AppState.addEventListener);
    mockState = { routes: [{ name: 'index' }] };
  });
  afterEach(() => jest.restoreAllMocks());

  const lines = () => info.mock.calls.map((c) => String(c[0]));

  it('logs the route list on mount and on change, the link segment and app state, never ids', async () => {
    const view = await render(<NavTrace />);
    expect(lines()).toContain('[navtrace] state index');
    await act(async () => {
      urlHandler?.({ url: 'promptly://export/secret-id' });
      appHandler?.('active');
    });
    mockState = { routes: [{ name: 'index' }, { name: 'export/[id]', params: { id: 'secret-id' } }] };
    await view.rerender(<NavTrace />);
    expect(lines()).toEqual(expect.arrayContaining(['[navtrace] url export', '[navtrace] appstate active', '[navtrace] state index,export/[id]']));
    expect(lines().join('\n')).not.toContain('secret');
    expect(view.toJSON()).toBeNull();
  });

  it('does not log the same route list twice on a re-render without a change', async () => {
    const view = await render(<NavTrace />);
    await view.rerender(<NavTrace />);
    expect(lines().filter((l) => l === '[navtrace] state index')).toHaveLength(1);
  });
});
