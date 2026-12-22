/**
 * @jest-environment node
 */
/*
 * B84 (WCAG 1.4.11 input boundaries): every outlined text field draws its outline with the
 * `inputBorder` token (≥ 3:1 on every surface, checked in theme/__tests__/contrast.test.ts) and at
 * least 1 pt wide, not the 1.2:1 `border` divider colour in a hairline.
 * The script editor and the caption cue fields are borderless writing surfaces inside a card and
 * are not covered here (docs/design/accessibility-audit.md, "Input boundaries").
 */
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { NameForm } from '../../components/NameForm';
import { TakeReview } from '../../features/recording/TakeReview';
import { useSettings } from '../../state/settings';
import { darkColors, lightColors } from '../../theme/tokens';
import { createRepos, renderScreen } from './testUtils';

/** A rendered host element (what getByTestId returns); `parent` walks host elements only. */
type Host = { type: unknown; props: Record<string, unknown>; parent: Host | null };

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  ...jest.requireActual('../../services/files'),
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: () => ({ currentTime: 0, duration: 10, play: jest.fn(), pause: jest.fn() }),
  VideoView: () => null,
}));
jest.mock('expo', () => ({ ...jest.requireActual('expo'), useEvent: (_p: unknown, _e: string, initial: unknown) => initial }));
jest.mock('../../services/ai', () => ({ ...jest.requireActual('../../services/ai'), aiAvailable: () => true, runStudio: jest.fn() }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useIsFocused: () => true,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: () => null },
  };
});

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  useSettings.getState().hydrate({ onboardingDone: true, aiConsent: true });
});

const OUTLINES = new Set([lightColors.inputBorder, darkColors.inputBorder]);

/** The outline of a field: its own border, or that of the nearest ancestor that draws one. */
function outline(field: Host): { color: unknown; width: number } {
  for (let el: Host | null = field; el; el = el.parent) {
    const s = (StyleSheet.flatten(el.props.style as StyleProp<ViewStyle>) ?? {}) as ViewStyle;
    if (typeof s.borderWidth === 'number' && s.borderWidth > 0) return { color: s.borderColor, width: s.borderWidth };
  }
  throw new Error('field has no outline');
}

function expectStrongOutline(field: Host) {
  const { color, width } = outline(field);
  expect(OUTLINES.has(color as string)).toBe(true);
  expect(width).toBeGreaterThanOrEqual(1);
}

it('the folder / name sheet field', async () => {
  await renderScreen(<NameForm placeholder="Name" submitLabel="Save" cancelLabel="Cancel" onSubmit={() => {}} onCancel={() => {}} />);
  expectStrongOutline(screen.getByTestId('name-form-input'));
});

it('the take note field', async () => {
  const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'a.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  await renderScreen(<TakeReview id={take.id} isBest={false} note={null} onChanged={() => {}} />);
  expectStrongOutline(screen.getByLabelText('Note on this take'));
});

it('the Library search field', async () => {
  const Library = require('../scripts/index').default;
  await renderScreen(<Library />);
  expectStrongOutline(await screen.findByTestId('library-search'));
});

it('the Studio fields', async () => {
  const Studio = require('../studio').default;
  await renderScreen(<Studio />);
  for (const label of ['What is the video about?', 'Key points (optional)', 'Audience (optional)']) expectStrongOutline(await screen.findByLabelText(label));
});

it('the caption Find and Replace fields', async () => {
  const take = await mockRepos.recordings.add({ scriptId: null, fileName: 'a.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  await mockRepos.recordings.saveCaptions(take.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hello' }] as never, 'clean');
  mockParams.id = take.id;
  const Captions = require('../captions/[id]').default;
  await renderScreen(<Captions />);
  await fireEvent.press(await screen.findByTestId('captions-find-toggle'));
  expectStrongOutline(screen.getByTestId('captions-find'));
  expectStrongOutline(screen.getByTestId('captions-replace'));
});
