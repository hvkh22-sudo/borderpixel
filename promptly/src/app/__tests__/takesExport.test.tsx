/**
 * @jest-environment node
 */
/* B113: takes and export additions. Script titles and a "Saved to Photos" badge on take rows, the
 * editor's own takes, a storage view with user-initiated deletes only (always confirmed), a
 * readable SRT file name and copying the caption text. Real storage (node:sqlite). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, I18nManager, StyleSheet, type AlertButton, type StyleProp, type TextStyle } from 'react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();
const mockParams: Record<string, string> = {};
const mockSizes: Record<string, number> = {};
const mockDeletedFiles: string[] = [];
const mockWritten: string[] = [];

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/recordings/${name}`, exists: true }),
  exportsDir: () => ({ uri: 'file:///cache/exports' }),
  fileSizeAt: (path: string) => mockSizes[path.split('/').pop()!] ?? 0,
  deleteRecordingFile: (name: string) => mockDeletedFiles.push(name),
}));
jest.mock('expo-file-system', () => ({
  File: class {
    mockName: string;
    constructor(dir: { uri: string } | string, name?: string) {
      this.mockName = name ?? String(dir);
    }
    get uri() {
      return `file:///cache/exports/${this.mockName}`;
    }
    async write() {
      mockWritten.push(this.mockName);
    }
    delete() {}
  },
}));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(() => Promise.resolve('')), setStringAsync: jest.fn(() => Promise.resolve(true)) }));
// Photos access never asked yet: the screen checks it before asking.
jest.mock('expo-media-library', () => ({
  getPermissionsAsync: jest.fn(() => Promise.resolve({ granted: false, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(),
  Asset: { create: jest.fn() },
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('../../services/deviceSupport', () => ({
  support: { burnIn: () => ({ ok: false, reason: 'flag_off' }), voiceFollow: () => ({ ok: true }), captions: () => ({ ok: true }) },
}));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null },
  };
});

const MB = 1024 * 1024;

/** Two presses in the same frame (a quick double tap), then a moment for the first action to run. */
async function doubleTap(target: Parameters<typeof fireEvent.press>[0]) {
  await act(async () => {
    fireEvent.press(target);
    fireEvent.press(target);
  });
  await act(() => new Promise((r) => setTimeout(r, 50)));
}
const pushesTo = (prefix: string) => mockPush.mock.calls.filter(([p]) => String(p).startsWith(prefix));

beforeEach(async () => {
  mockRepos = await createRepos();
  mockPush.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  for (const k of Object.keys(mockSizes)) delete mockSizes[k];
  mockDeletedFiles.length = 0;
  mockWritten.length = 0;
});
afterEach(() => jest.restoreAllMocks());

const take = (scriptId: string | null, fileName: string, durationMs = 4000) =>
  mockRepos.recordings.add({ scriptId, fileName, durationMs, width: null, height: null, status: 'ready' });

const Takes = () => {
  const Screen = require('../takes').default;
  return <Screen />;
};

describe('Takes rows', () => {
  it('name their script and show when a take was saved to Photos', async () => {
    const s = await mockRepos.scripts.create({ title: 'Product launch', body: 'Hi' });
    const a = await take(s.id, 'a.mp4');
    await take(null, 'b.mp4');
    await mockRepos.recordings.markSavedToLibrary(a.id);
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(2));
    expect(screen.getAllByTestId('takes-item-script').map((n) => n.props.children)).toEqual(['Product launch']);
    expect(screen.getAllByTestId('takes-item-saved')).toHaveLength(1);
    const labels = screen.getAllByTestId('takes-item').map((n) => n.props.accessibilityLabel as string);
    expect(labels.find((l) => l.includes('Product launch'))).toContain('Saved to Photos');
    expect(labels.filter((l) => l.includes('Saved to Photos'))).toHaveLength(1);
  });

  it('do not say Saved to Photos after Restore sound replaced the silent file that was saved', async () => {
    const r = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    await mockRepos.recordings.markSavedToLibrary(r.id);
    await mockRepos.recordings.replaceWithMerged(r.id, 'take_av.mp4');
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(1));
    expect(screen.queryByTestId('takes-item-saved')).toBeNull();
    expect(screen.getByTestId('takes-item').props.accessibilityLabel).not.toContain('Saved to Photos');
  });

  it('with a script id, list only that script’s takes under its title', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'Hi' });
    await take(s.id, 'a.mp4');
    await take('other', 'b.mp4');
    await take(s.id, 'c.mp4');
    mockParams.scriptId = s.id;
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(2));
    expect(screen.getByTestId('takes-for-script')).toHaveTextContent('Takes of “\u2068Launch\u2069”');
  });
});

describe('Home recent takes', () => {
  it('name their script', async () => {
    require('../../state/access').useAccess.setState({ loaded: true });
    require('../../state/settings').useSettings.getState().hydrate({ onboardingDone: true });
    const s = await mockRepos.scripts.create({ title: 'Product launch', body: 'Hi' });
    await take(s.id, 'a.mp4');
    await take(null, 'b.mp4');
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await waitFor(() => expect(screen.getAllByTestId('home-take-item')).toHaveLength(2));
    expect(screen.getAllByTestId('home-take-script').map((n) => n.props.children)).toEqual(['Product launch']);
    const labels = screen.getAllByTestId('home-take-item').map((n) => n.props.accessibilityLabel as string);
    expect(labels.filter((l) => l.startsWith('Product launch, '))).toHaveLength(1);
  });
});

describe('Script titles on take lists align for <Text> in an RTL UI', () => {
  // <Text> swaps 'left'/'right' in an RTL layout, so the physical-edge style for inputs would put
  // a Hebrew title on the left of a Hebrew UI. Text gets the swapped value instead.
  const styleOf = (node: { props: Record<string, unknown> }) => StyleSheet.flatten(node.props.style as StyleProp<TextStyle>);

  it('takes rows: a Hebrew title in a Hebrew UI starts on the right; a Latin one on the left', async () => {
    jest.replaceProperty(I18nManager, 'isRTL', true);
    const he = await mockRepos.scripts.create({ title: 'השקת מוצר', body: 'Hi' });
    const en = await mockRepos.scripts.create({ title: 'Product launch', body: 'Hi' });
    await take(he.id, 'a.mp4');
    await take(en.id, 'b.mp4');
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item-script')).toHaveLength(2));
    const byTitle = Object.fromEntries(screen.getAllByTestId('takes-item-script').map((n) => [n.props.children, styleOf(n)]));
    expect(byTitle['השקת מוצר']).toMatchObject({ writingDirection: 'rtl', textAlign: 'left' });
    expect(byTitle['Product launch']).toMatchObject({ writingDirection: 'ltr', textAlign: 'right' });
  });

  it('takes rows in an LTR UI keep the plain values', async () => {
    jest.replaceProperty(I18nManager, 'isRTL', false);
    const he = await mockRepos.scripts.create({ title: 'השקת מוצר', body: 'Hi' });
    await take(he.id, 'a.mp4');
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item-script')).toHaveLength(1));
    expect(styleOf(screen.getByTestId('takes-item-script'))).toMatchObject({ writingDirection: 'rtl', textAlign: 'right' });
  });

  it('the single-script header keeps the UI direction and isolates the title', async () => {
    jest.replaceProperty(I18nManager, 'isRTL', true);
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'Hi' });
    await take(s.id, 'a.mp4');
    mockParams.scriptId = s.id;
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getByTestId('takes-for-script')).toBeTruthy());
    const header = screen.getByTestId('takes-for-script');
    expect(header).toHaveTextContent('Takes of “\u2068Launch\u2069”');
    const style = styleOf(header);
    expect(style?.writingDirection).toBeUndefined();
    expect(style?.textAlign).toBeUndefined();
  });

  it('home recent takes: a Hebrew title in a Hebrew UI starts on the right', async () => {
    jest.replaceProperty(I18nManager, 'isRTL', true);
    require('../../state/access').useAccess.setState({ loaded: true });
    require('../../state/settings').useSettings.getState().hydrate({ onboardingDone: true });
    const he = await mockRepos.scripts.create({ title: 'השקת מוצר', body: 'Hi' });
    const en = await mockRepos.scripts.create({ title: 'Product launch', body: 'Hi' });
    await take(he.id, 'a.mp4');
    await take(en.id, 'b.mp4');
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await waitFor(() => expect(screen.getAllByTestId('home-take-script')).toHaveLength(2));
    const byTitle = Object.fromEntries(screen.getAllByTestId('home-take-script').map((n) => [n.props.children, styleOf(n)]));
    expect(byTitle['השקת מוצר']).toMatchObject({ writingDirection: 'rtl', textAlign: 'left' });
    expect(byTitle['Product launch']).toMatchObject({ writingDirection: 'ltr', textAlign: 'right' });
  });
});

describe('Takes storage view', () => {
  it('keeps room for the summary when the Manage label is long (es/pt): the button shrinks and wraps', async () => {
    await take(null, 'a.mp4');
    mockSizes['a.mp4'] = 12.5 * MB;
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(1));
    await fireEvent.press(screen.getByTestId('takes-manage'));
    expect(StyleSheet.flatten(screen.getByTestId('takes-storage-summary').props.style)).toMatchObject({ minWidth: 120 });
    expect(StyleSheet.flatten(screen.getByTestId('takes-manage').props.style)).toMatchObject({ flexShrink: 1 });
  });

  it('shows each take’s size and the total, only after the user opens it', async () => {
    await take(null, 'a.mp4');
    await take(null, 'b.mp4');
    mockSizes['a.mp4'] = 12.5 * MB;
    mockSizes['b.mp4'] = 300 * 1024;
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(2));
    expect(screen.queryByTestId('takes-item-size')).toBeNull();
    expect(screen.queryByTestId('takes-item-delete')).toBeNull();

    await fireEvent.press(screen.getByTestId('takes-manage'));
    expect(screen.getByTestId('takes-storage-summary')).toHaveTextContent('2 takes · 12.8 MB');
    expect(screen.getAllByTestId('takes-item-size').map((n) => n.props.children)).toEqual(['300 KB', '12.5 MB']);
    expect(screen.getAllByTestId('takes-item-delete')).toHaveLength(2);
    // Same button closes it (it is a toggle, and says so).
    expect(screen.getByTestId('takes-manage').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('takes-manage'));
    expect(screen.queryByTestId('takes-item-delete')).toBeNull();
  });

  it('deletes a take only after the user confirms, and Cancel keeps it', async () => {
    await take(null, 'a.mp4');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(1));
    await fireEvent.press(screen.getByTestId('takes-manage'));
    const del = screen.getByTestId('takes-item-delete');
    expect(del.props.accessibilityLabel).toMatch(/^Delete take from /);
    await fireEvent.press(del);
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, message, buttons] = alert.mock.calls[0]! as [string, string, AlertButton[]];
    expect(title).toBe('Delete take');
    expect(message).toContain('permanently deletes');
    // Nothing is deleted while the question is open.
    expect(mockDeletedFiles).toEqual([]);
    expect(await mockRepos.recordings.list()).toHaveLength(1);

    buttons.find((b) => b.style === 'cancel')!.onPress?.();
    expect(mockDeletedFiles).toEqual([]);
    expect(await mockRepos.recordings.list()).toHaveLength(1);

    await buttons.find((b) => b.style === 'destructive')!.onPress?.();
    await waitFor(() => expect(screen.queryAllByTestId('takes-item')).toHaveLength(0));
    expect(mockDeletedFiles).toEqual(['a.mp4']);
    expect(await mockRepos.recordings.list()).toHaveLength(0);
  });
});

describe('Editor: this script’s takes', () => {
  const Editor = () => {
    const Screen = require('../scripts/[id]').default;
    return <Screen />;
  };

  it('shows how many takes the script has and opens them', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'Hello there' });
    await take(s.id, 'a.mp4');
    await take(s.id, 'b.mp4');
    await take('other', 'c.mp4');
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    const chip = await screen.findByTestId('editor-takes-chip');
    expect(chip).toHaveTextContent(/(^|[^0-9])2 takes$/);
    expect(chip.props.accessibilityLabel).toBe('2 takes');
    expect(chip.props.accessibilityHint).toBe('Shows this script’s takes');
    await fireEvent.press(chip);
    expect(mockPush).toHaveBeenCalledWith(`/takes?scriptId=${s.id}`);
  });

  it('shows no chip for a script without takes', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'Hello there' });
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await screen.findByTestId('editor-folder-chip');
    expect(screen.queryByTestId('editor-takes-chip')).toBeNull();
  });
});

describe('Double taps open one screen', () => {
  // Two take screens would both auto-play, and the hidden one keeps playing sound.
  it('a take row opens one take screen', async () => {
    const a = await take(null, 'a.mp4');
    await renderScreen(<Takes />);
    await waitFor(() => expect(screen.getAllByTestId('takes-item')).toHaveLength(1));
    await doubleTap(screen.getByTestId('takes-item'));
    expect(pushesTo('/take/')).toEqual([[`/take/${a.id}`]]);
  });

  it('a Home take card opens one take screen', async () => {
    require('../../state/access').useAccess.setState({ loaded: true });
    require('../../state/settings').useSettings.getState().hydrate({ onboardingDone: true });
    const a = await take(null, 'a.mp4');
    const Home = require('../index').default;
    await renderScreen(<Home />);
    await waitFor(() => expect(screen.getAllByTestId('home-take-item')).toHaveLength(1));
    await doubleTap(screen.getByTestId('home-take-item'));
    expect(pushesTo('/take/')).toEqual([[`/take/${a.id}`]]);
  });

  const Editor = () => {
    const Screen = require('../scripts/[id]').default;
    return <Screen />;
  };

  it('the editor’s takes chip opens one takes list', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'Hello there' });
    await take(s.id, 'a.mp4');
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await doubleTap(await screen.findByTestId('editor-takes-chip'));
    expect(pushesTo('/takes')).toEqual([[`/takes?scriptId=${s.id}`]]);
  });

  // A second Studio would load the older text, and a draft applied from it overwrites the newer one.
  it('the editor’s Studio/Versions button opens one Studio', async () => {
    const s = await mockRepos.scripts.create({ title: 'Launch', body: 'Hello there' });
    await mockRepos.scripts.addVersion(s.id, 'older', 'before_ai');
    mockParams.id = s.id;
    await renderScreen(<Editor />);
    await doubleTap(await screen.findByTestId('editor-ai'));
    expect(pushesTo('/studio')).toEqual([[`/studio?scriptId=${s.id}`]]);
  });
});

describe('Export additions', () => {
  const Export = () => {
    const Screen = require('../export/[id]').default;
    return <Screen />;
  };
  const captioned = async (scriptId: string | null) => {
    const r = await take(scriptId, 'take.mp4');
    await mockRepos.recordings.saveCaptions(r.id, [
      { id: 'c1', startMs: 0, endMs: 1000, text: 'Hello\nthere' },
      { id: 'c2', startMs: 1000, endMs: 2000, text: 'friends' },
    ] as never, 'clean');
    mockParams.id = r.id;
    return r;
  };

  it('names the SRT file after the script and the take time', async () => {
    const s = await mockRepos.scripts.create({ title: 'Product launch', body: 'Hi' });
    const r = await captioned(s.id);
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-srt'));
    await waitFor(() => expect(mockWritten).toHaveLength(1));
    const { srtFileName } = require('../../features/takes/takeFiles');
    expect(mockWritten[0]).toBe(srtFileName('Product launch', r.createdAt));
    expect(mockWritten[0]).toMatch(/^Product-launch_\d{4}-\d{2}-\d{2}_\d{4}\.srt$/);
  });

  it('copies the caption text as one paragraph and says so', async () => {
    await captioned(null);
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-copy-captions'));
    const Clipboard = require('expo-clipboard');
    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Hello there friends'));
    expect(await screen.findByTestId('export-status')).toHaveTextContent('Caption text copied. Paste it into your post description.');
  });

  it('has no copy button without captions, and marks a take already saved to Photos', async () => {
    const r = await take(null, 'take.mp4');
    await mockRepos.recordings.markSavedToLibrary(r.id);
    mockParams.id = r.id;
    await renderScreen(<Export />);
    const badge = await screen.findByTestId('export-saved-before');
    expect(badge).toHaveTextContent(/Already saved to Photos$/);
    // Read as one element; the check mark is decorative.
    expect(badge.props.accessibilityLabel).toBe('Already saved to Photos');
    expect(screen.queryByTestId('export-copy-captions')).toBeNull();
  });

  it('drops the saved badge once Restore sound replaces the silent file that was saved to Photos', async () => {
    const r = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready', audioMissing: true });
    await mockRepos.recordings.markSavedToLibrary(r.id);
    await mockRepos.recordings.replaceWithMerged(r.id, 'take_av.mp4');
    mockParams.id = r.id;
    await renderScreen(<Export />);
    await screen.findByTestId('export-save-photos');
    expect(screen.queryByTestId('export-saved-before')).toBeNull();
  });

  // Chosen behaviour: the badge describes the take as it is now, so a save in this visit shows it
  // too (a second tap would add a duplicate to Photos). A failed save shows nothing.
  it('shows the saved badge after Save to Photos succeeds in this visit, not after a denied one', async () => {
    const ml = require('expo-media-library');
    const r = await take(null, 'take.mp4');
    mockParams.id = r.id;
    await renderScreen(<Export />);
    await screen.findByTestId('export-save-photos');
    expect(screen.queryByTestId('export-saved-before')).toBeNull();

    ml.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });
    await fireEvent.press(screen.getByTestId('export-save-photos'));
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent(/.+/));
    expect(screen.queryByTestId('export-saved-before')).toBeNull();

    ml.requestPermissionsAsync.mockResolvedValueOnce({ granted: true });
    ml.Asset.create.mockResolvedValueOnce({});
    await fireEvent.press(screen.getByTestId('export-save-photos'));
    expect(await screen.findByTestId('export-saved-before')).toHaveTextContent(/Already saved to Photos$/);
    expect(screen.getByTestId('export-status')).toHaveTextContent('Saved to your Photos');
    expect((await mockRepos.recordings.get(r.id))?.savedToLibrary).toBe(true);
  });
});
