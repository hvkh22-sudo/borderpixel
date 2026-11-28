/**
 * @jest-environment node
 */
/* Accessibility audit, part 2: take, captions, export, privacy, help and subscription screens. Every
 * pressable host element must expose a role and a name (label or visible text). */
import { screen } from '@testing-library/react-native';

import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  exportsDir: () => ({ uri: 'file:///cache/exports' }),
  availableBytes: () => Number.MAX_SAFE_INTEGER,
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), useEvent: (_p: unknown, _e: string, initial: unknown) => initial }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
    Redirect: () => null,
  };
});
jest.mock('../../services/purchases', () => ({
  fetchPackages: async () => ({ monthly: null, annual: null, lifetime: null }),
  fetchCustomerInfo: async () => null,
  manageSubscriptions: jest.fn(),
  restore: jest.fn(),
}));

type Node = { type: unknown; props: Record<string, unknown>; children: (Node | string)[] };
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : [n.props.accessibilityLabel as string | undefined, ...n.children.map(textOf)].filter(Boolean).join(' ');
function unnamedControls(): string[] {
  const bad: string[] = [];
  let controls = 0;
  const visit = (n: Node | string) => {
    if (typeof n === 'string') return;
    if (n.props.accessibilityElementsHidden || n.props.importantForAccessibility === 'no-hide-descendants') return;
    if (typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false) {
      controls++;
      const name = ((n.props.accessibilityLabel as string | undefined) ?? textOf(n)).trim();
      const role = n.props.accessibilityRole ?? n.props.role;
      if (!name || !role) bad.push(`${String(n.props.testID ?? n.type)} role=${String(role)} name="${name}"`);
    }
    n.children.forEach(visit);
  };
  visit(screen.toJSON() as unknown as Node);
  if (controls === 0) bad.push('no controls found');
  return bad;
}

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  useSettings.getState().hydrate({ onboardingDone: true });
});

describe('Accessibility audit (take screens and settings pages)', () => {
  it.each([
    ['Take', () => require('../take/[id]').default],
    ['Captions', () => require('../captions/[id]').default],
    ['Export', () => require('../export/[id]').default],
  ])('%s: every control has a role and a name', async (_name, load) => {
    const r = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
    await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hello' }] as never, 'clean');
    mockParams.id = r.id;
    const Screen = load();
    await renderScreen(<Screen />);
    await new Promise((res) => setTimeout(res, 50));
    expect(unnamedControls()).toEqual([]);
  });

  it.each([
    ['Privacy', () => require('../settings/privacy').default],
    ['Help', () => require('../settings/help').default],
    ['Subscription', () => require('../settings/subscription').default],
  ])('%s: every control has a role and a name', async (_name, load) => {
    const Screen = load();
    await renderScreen(<Screen />);
    await new Promise((res) => setTimeout(res, 50));
    expect(unnamedControls()).toEqual([]);
  });
});
