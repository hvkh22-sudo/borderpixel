/**
 * @jest-environment node
 */
/*
 * The Library's duration estimate reads each script's whole body. Remounting the Library (a fresh
 * Stack screen) or scrolling rows back in must not tokenize an unchanged body again; a changed
 * body is read once more.
 */
import { screen } from '@testing-library/react-native';

import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});
// countPauses runs once per tokenization of a body (next to countWords), so its calls count reads.
jest.mock('../../features/teleprompter/marks', () => {
  const actual = jest.requireActual('../../features/teleprompter/marks');
  return { ...actual, countPauses: jest.fn(actual.countPauses) };
});

const { countPauses } = jest.requireMock('../../features/teleprompter/marks') as { countPauses: jest.Mock };
const readsOf = (body: string) => countPauses.mock.calls.filter((c) => c[0] === body).length;

beforeEach(async () => {
  mockRepos = await createRepos();
  useSettings.getState().hydrate({ onboardingDone: true });
});

it('does not re-tokenize unchanged bodies when the Library mounts again', async () => {
  const bodyA = 'Library cache alpha: wake up early and film the sunrise before work. // Then speak.';
  const bodyB = 'Library cache beta: use soft window light and keep the phone at eye level.';
  await mockRepos.scripts.create({ title: 'Cache alpha', body: bodyA });
  const b = await mockRepos.scripts.create({ title: 'Cache beta', body: bodyB });
  const Library = require('../scripts/index').default;

  const first = await renderScreen(<Library />);
  await screen.findByText('Cache alpha');
  await screen.findByText('Cache beta');
  expect(readsOf(bodyA)).toBe(1);
  expect(readsOf(bodyB)).toBe(1);
  await first.unmount();

  // A fresh Library screen with the same bodies: every row mounts again, nothing is re-read.
  const second = await renderScreen(<Library />);
  await screen.findByText('Cache alpha');
  await screen.findByText('Cache beta');
  expect(readsOf(bodyA)).toBe(1);
  expect(readsOf(bodyB)).toBe(1);
  await second.unmount();

  // An edited body is read once, the unchanged one still is not.
  const bodyB2 = `${bodyB} Add a closing line.`;
  await mockRepos.scripts.update(b.id, { body: bodyB2 });
  await renderScreen(<Library />);
  await screen.findByText('Cache beta');
  expect(readsOf(bodyA)).toBe(1);
  expect(readsOf(bodyB2)).toBe(1);
});
