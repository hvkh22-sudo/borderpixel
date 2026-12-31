/**
 * @jest-environment node
 */
/* B98: small Library and editor fixes. B100: an untouched empty script is not left behind.
 * Real storage (node:sqlite). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { AccessibilityInfo, Platform } from 'react-native';

import { INITIAL_FIRST_RUN } from '../../features/onboarding/firstRun';
import { setAnalyticsSink, type AnalyticsEvent } from '../../services/analytics';
import { useFirstRun } from '../../state/firstRun';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockPush = jest.fn();
const mockParams: Record<string, string> = {};
/** Focus effects of the mounted screens, so a test can blur and refocus one that stays mounted. */
const mockFocus = { entries: new Set<{ cb: () => void | (() => void); cleanup?: void | (() => void) }>() };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: (...a: unknown[]) => mockPush(...a), back: jest.fn() },
    useIsFocused: () => true,
    useLocalSearchParams: () => mockParams,
    Redirect: () => null,
    // Mount is the first focus and unmount the last blur; blur() and refocus() cover a screen that
    // stays mounted under another one (Prepare, Studio, Takes pushed on top of the editor).
    useFocusEffect: (cb: () => void | (() => void)) =>
      React.useEffect(() => {
        const entry = { cb, cleanup: cb() };
        mockFocus.entries.add(entry);
        return () => {
          mockFocus.entries.delete(entry);
          const cleanup = entry.cleanup;
          entry.cleanup = undefined;
          if (cleanup) cleanup();
        };
      }, [cb]),
    // Render header buttons so they can be pressed like any other control.
    Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null },
  };
});

const blur = () =>
  act(async () =>
    mockFocus.entries.forEach((e) => {
      const cleanup = e.cleanup;
      e.cleanup = undefined;
      if (cleanup) cleanup();
    }),
  );
const refocus = () => act(async () => mockFocus.entries.forEach((e) => void (e.cleanup = e.cb())));

let events: AnalyticsEvent[] = [];
beforeEach(async () => {
  mockRepos = await createRepos();
  mockPush.mockClear();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  events = [];
  setAnalyticsSink((e) => events.push(e));
  useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
});
afterEach(() => jest.restoreAllMocks());

const Library = () => {
  const Screen = require('../scripts/index').default;
  return <Screen />;
};
const Editor = () => {
  const Screen = require('../scripts/[id]').default;
  return <Screen />;
};
const TestButton = ({ testID, onPress }: { testID: string; onPress: () => void }) => {
  const { Pressable } = require('react-native');
  return <Pressable testID={testID} onPress={onPress} />;
};
const strip = (e: AnalyticsEvent) => {
  const { t: _t, ...rest } = e as AnalyticsEvent & { t?: number };
  return rest;
};

describe('Library + button', () => {
  it('tracks script_created with source library; the first-run step waits for the editor to save text', async () => {
    await renderScreen(<Library />);
    await screen.findByText('No scripts yet');
    await fireEvent.press(screen.getByTestId('library-new-script'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/scripts\//)));
    expect(events.filter((e) => e.name === 'script_created').map(strip)).toEqual([{ name: 'script_created', source: 'library' }]);
    // An untouched blank script is discarded (B100), so it must not tick "Write a script".
    expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
  });
});

// The Favorites filter lists starred scripts only, so a + made there unstarred vanished from the view
// it was made in (the same pattern Duplicate had). It is starred at creation, and an untouched one is
// still discarded on Back (B100): a star it got at creation is not the user's own.
describe('Library + in the Favorites filter', () => {
  const React = require('react');
  /** The Library with the editor pushed over it, as in the app (the list stays mounted under it). */
  const LibraryUnderEditor = () => {
    const [editorOpen, setEditorOpen] = React.useState(false);
    return (
      <>
        <Library />
        {editorOpen ? <Editor /> : null}
        <TestButton testID="test-open-editor" onPress={() => setEditorOpen(true)} />
        <TestButton testID="test-leave-editor" onPress={() => setEditorOpen(false)} />
      </>
    );
  };
  /** Shows a filter, presses +, opens the editor on the new script and leaves it with Back. */
  const newScriptIn = async (chip: 'folder-chip-favorites' | 'folder-chip-all', type?: string) => {
    await mockRepos.scripts.create({ title: 'Starred', body: 'Hello there', favorite: true });
    await renderScreen(<LibraryUnderEditor />);
    await fireEvent.press(await screen.findByTestId(chip));
    await screen.findByText('Starred');
    await fireEvent.press(screen.getByTestId('library-new-script'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(expect.stringMatching(/^\/scripts\//)));
    const id = String(mockPush.mock.calls[0][0]).replace('/scripts/', '');
    mockParams.id = id;
    await fireEvent.press(screen.getByTestId('test-open-editor'));
    await waitFor(() => expect(screen.getByTestId('editor-body').props.editable).toBe(true));
    if (type !== undefined) await fireEvent.changeText(screen.getByTestId('editor-body'), type);
    await fireEvent.press(screen.getByTestId('test-leave-editor'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByTestId('editor-body')).toBeNull();
    return id;
  };

  it('+, text typed, Back: the script is starred and listed in Favorites', async () => {
    const id = await newScriptIn('folder-chip-favorites', 'Fresh idea');
    expect(await mockRepos.scripts.get(id)).toMatchObject({ body: 'Fresh idea', favorite: true });
    // Its row (title and first line) is listed next to the other starred script.
    await waitFor(() => expect(screen.getAllByTestId('library-script-item')).toHaveLength(2));
    expect(screen.getAllByText('Fresh idea').length).toBeGreaterThan(0);
    expect(screen.getByTestId('folder-chip-favorites').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('+, Back without typing: no script is left (soft-deleted, restorable)', async () => {
    const id = await newScriptIn('folder-chip-favorites');
    expect(await mockRepos.scripts.get(id)).toBeNull();
    expect((await mockRepos.scripts.list()).map((s) => s.title)).toEqual(['Starred']);
    await mockRepos.scripts.restore(id);
    expect(await mockRepos.scripts.get(id)).toMatchObject({ body: '', favorite: true });
  });

  it('+ in All is not starred', async () => {
    const id = await newScriptIn('folder-chip-all', 'Fresh idea');
    expect(await mockRepos.scripts.get(id)).toMatchObject({ body: 'Fresh idea', favorite: false });
  });
});

describe('Library empty state', () => {
  it('explains what to do and offers a button that opens the create screen', async () => {
    await renderScreen(<Library />);
    expect(await screen.findByText('No scripts yet')).toBeTruthy();
    expect(screen.getByText('Write, paste or import a script, then read it from the prompter while you record.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('library-empty-new'));
    expect(mockPush).toHaveBeenCalledWith('/create');
  });

  it('is not shown with a search that matches nothing', async () => {
    await mockRepos.scripts.create({ title: 'Morning', body: 'wake up' });
    await renderScreen(<Library />);
    await screen.findByText('Morning');
    await fireEvent.changeText(screen.getByLabelText('Search scripts'), 'zzz');
    expect(await screen.findByText('No scripts match “\u2068zzz\u2069”')).toBeTruthy();
    expect(screen.queryByTestId('library-empty-new')).toBeNull();
  });
});

describe('Library search clear button', () => {
  it('Android: a clear button appears with text and empties the search', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await mockRepos.scripts.create({ title: 'Morning', body: 'wake up' });
    await renderScreen(<Library />);
    await screen.findByText('Morning');
    expect(screen.queryByTestId('library-search-clear')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Search scripts'), 'zzz');
    await fireEvent.press(await screen.findByTestId('library-search-clear'));
    expect(screen.getByLabelText('Search scripts').props.value).toBe('');
    expect(await screen.findByText('Morning')).toBeTruthy();
    expect(screen.queryByTestId('library-search-clear')).toBeNull();
  });

  it('iOS keeps the native clear button instead', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await renderScreen(<Library />);
    await screen.findByText('No scripts yet');
    await fireEvent.changeText(screen.getByLabelText('Search scripts'), 'zzz');
    expect(screen.getByLabelText('Search scripts').props.clearButtonMode).toBe('while-editing');
    expect(screen.queryByTestId('library-search-clear')).toBeNull();
  });
});

describe('Duplicate folder names', () => {
  it('a name already used (any letter case) is refused with an inline message', async () => {
    await mockRepos.folders.create('Drafts');
    await renderScreen(<Library />);
    await fireEvent.press(await screen.findByLabelText('New folder'));
    await fireEvent.changeText(await screen.findByLabelText('Folder name'), '  drafts ');
    expect(await screen.findByText('A folder with this name already exists.')).toBeTruthy();
    expect(screen.getByTestId('name-form-submit')).toBeDisabled();
    await fireEvent(screen.getByLabelText('Folder name'), 'submitEditing');
    expect((await mockRepos.folders.list()).map((f) => f.name)).toEqual(['Drafts']);

    await fireEvent.changeText(screen.getByLabelText('Folder name'), 'Drafts 2');
    expect(screen.queryByText('A folder with this name already exists.')).toBeNull();
    expect(screen.getByTestId('name-form-submit')).not.toBeDisabled();
  });

  it('renaming a folder to its own name in another case is allowed', async () => {
    const f = await mockRepos.folders.create('drafts');
    await renderScreen(<Library />);
    await fireEvent(await screen.findByLabelText('drafts, 0 scripts'), 'longPress');
    await fireEvent.press(await screen.findByLabelText('Rename'));
    await fireEvent.changeText(await screen.findByDisplayValue('drafts'), 'Drafts');
    expect(screen.queryByText('A folder with this name already exists.')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Save'));
    await waitFor(async () => expect((await mockRepos.folders.get(f.id))?.name).toBe('Drafts'));
  });
});

// The copy lands without moving focus and the Library has no live region for it, so the copy is
// announced on both platforms.
describe('Duplicate in the Favorites filter', () => {
  const setupFavorite = async (os: 'ios' | 'android') => {
    jest.replaceProperty(Platform, 'OS', os);
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const s = await mockRepos.scripts.create({ title: 'Starred', body: 'Hello there' });
    await mockRepos.scripts.update(s.id, { favorite: true });
    await renderScreen(<Library />);
    await fireEvent.press(await screen.findByTestId('folder-chip-favorites'));
    await screen.findByText('Starred');
    // The preset's announce mock is shared, so calls from earlier tests would satisfy the check.
    announce.mockClear();
    return announce;
  };

  it.each(['ios', 'android'] as const)('%s: the row menu copy is listed and announced', async (os) => {
    const announce = await setupFavorite(os);
    await fireEvent.press(screen.getByTestId('library-script-more'));
    await fireEvent.press(await screen.findByTestId('script-action-duplicate'));
    expect(await screen.findByText('Starred (copy)')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Copy created');
  });

  it.each(['ios', 'android'] as const)('%s: the screen-reader action copy is listed and announced', async (os) => {
    const announce = await setupFavorite(os);
    await fireEvent(screen.getByTestId('library-script-item'), 'accessibilityAction', { nativeEvent: { actionName: 'duplicate' } });
    expect(await screen.findByText('Starred (copy)')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Copy created');
  });
});

// Undo unmounts the snackbar (and its Android live region) under the user's focus, so the restore
// is announced on both platforms.
describe('Library Undo after delete', () => {
  const deleteThenUndo = async (os: 'ios' | 'android') => {
    jest.replaceProperty(Platform, 'OS', os);
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const s = await mockRepos.scripts.create({ title: 'Keeper', body: 'Hello there' });
    await renderScreen(<Library />);
    await fireEvent(await screen.findByTestId('library-script-item'), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    await waitFor(async () => expect(await mockRepos.scripts.get(s.id)).toBeNull());
    announce.mockClear();
    return { announce, s };
  };

  it.each(['ios', 'android'] as const)('%s: announces the restore', async (os) => {
    const { announce, s } = await deleteThenUndo(os);
    await fireEvent.press(await screen.findByTestId('library-undo'));
    await waitFor(() => expect(announce).toHaveBeenCalledWith('Script restored'));
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'Keeper' });
    expect(screen.queryByTestId('library-undo-snackbar')).toBeNull();
  });

  it('says nothing when the restore fails', async () => {
    const { announce } = await deleteThenUndo('android');
    const { Alert } = require('react-native');
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(mockRepos.scripts, 'restore').mockRejectedValueOnce(new Error('disk'));
    await fireEvent.press(await screen.findByTestId('library-undo'));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(announce).not.toHaveBeenCalledWith('Script restored');
  });
});

describe('Editor paste with an empty clipboard', () => {
  it('says the clipboard is empty and changes nothing', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('');
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await renderScreen(<Editor />);
    await screen.findByDisplayValue('Hello there');
    await fireEvent.press(screen.getByTestId('editor-paste'));
    expect(await screen.findByTestId('editor-paste-empty')).toHaveTextContent('Your clipboard is empty.');
    expect(announce).toHaveBeenCalledWith('Your clipboard is empty.');
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello there');
    // The note goes away with the next edit.
    await fireEvent.changeText(screen.getByTestId('editor-body'), 'Hello there!');
    expect(screen.queryByTestId('editor-paste-empty')).toBeNull();
  });
});

// expo-sqlite on iOS binds text as a C string, so a U+0000 from the clipboard cut the script there.
describe('Editor paste of a clip with U+0000', () => {
  it('appends the clip without the NUL and never passes one to storage', async () => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('More\u0000 words\n\n\n  here');
    const update = jest.spyOn(mockRepos.scripts, 'update');
    await renderScreen(<Editor />);
    await screen.findByDisplayValue('Hello there');
    await fireEvent.press(screen.getByTestId('editor-paste'));
    const expected = 'Hello there\n\nMore words\n\n\n  here';
    await waitFor(() => expect(screen.getByTestId('editor-body').props.value).toBe(expected));
    await waitFor(() => expect(update).toHaveBeenCalledWith(s.id, expect.objectContaining({ body: expected })));
    expect(JSON.stringify(update.mock.calls)).not.toContain('\\u0000');
  });
});

// iOS 16+: a denied "Allow Paste" prompt (or Paste from Other Apps = Deny) makes the read come back
// '' while the clipboard does hold text, so "empty" would be wrong.
describe('Editor paste when iOS denies clipboard access', () => {
  const os = Platform.OS;
  const DENIED =
    'Camfident couldn’t read the clipboard. Allow pasting from other apps in Settings, or long-press in a script’s text and tap Paste.';
  beforeEach(() => Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true }));
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    // Paths that never ask (only spaces, Android) leave their queued answer behind: drop it.
    jest.mocked(Clipboard.hasStringAsync).mockReset().mockImplementation(() => Promise.resolve(false));
  });
  const openAndPaste = async (clip: string, hasString: boolean | Error) => {
    const s = await mockRepos.scripts.create({ title: 'Draft', body: 'Hello there' });
    mockParams.id = s.id;
    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce(clip);
    if (hasString instanceof Error) jest.mocked(Clipboard.hasStringAsync).mockRejectedValueOnce(hasString);
    else jest.mocked(Clipboard.hasStringAsync).mockResolvedValueOnce(hasString);
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The preset's announce mock is shared, so calls from earlier tests would satisfy the check.
    announce.mockClear();
    await renderScreen(<Editor />);
    await screen.findByDisplayValue('Hello there');
    await fireEvent.press(screen.getByTestId('editor-paste'));
    return announce;
  };

  it('says the app could not read it, offers Settings, and changes nothing', async () => {
    const { Linking } = require('react-native');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const announce = await openAndPaste('', true);
    expect(await screen.findByTestId('editor-paste-empty')).toHaveTextContent(DENIED);
    expect(announce).toHaveBeenCalledWith(DENIED);
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello there');
    await fireEvent.press(screen.getByTestId('editor-paste-settings'));
    expect(openSettings).toHaveBeenCalled();
    // The note and its button go away with the next edit.
    await fireEvent.changeText(screen.getByTestId('editor-body'), 'Hello there!');
    expect(screen.queryByTestId('editor-paste-empty')).toBeNull();
    expect(screen.queryByTestId('editor-paste-settings')).toBeNull();
  });

  it.each([
    ['nothing on the clipboard', '', false],
    ['the check fails', '', new Error('pasteboard')],
    ['only spaces on the clipboard', '  \n ', true],
  ] as const)('still says empty when %s', async (_case, clip, hasString) => {
    const announce = await openAndPaste(clip, hasString);
    expect(await screen.findByTestId('editor-paste-empty')).toHaveTextContent('Your clipboard is empty.');
    expect(announce).toHaveBeenCalledWith('Your clipboard is empty.');
    expect(screen.queryByTestId('editor-paste-settings')).toBeNull();
    expect(screen.getByTestId('editor-body').props.value).toBe('Hello there');
  });

  it('keeps "empty" on Android, where an empty read is not a denial', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    await openAndPaste('', true);
    expect(await screen.findByTestId('editor-paste-empty')).toHaveTextContent('Your clipboard is empty.');
    expect(screen.queryByTestId('editor-paste-settings')).toBeNull();
  });
});

describe('Untouched empty scripts (B100)', () => {
  // The untitled text the Library + button and Create › Blank give a new script.
  const UNTITLED = 'Untitled script';
  const openAndLeave = async (id: string, edit?: (s: typeof screen) => Promise<void>) => {
    mockParams.id = id;
    const view = await renderScreen(<Editor />);
    await waitFor(() => expect(screen.getByTestId('editor-body').props.editable).toBe(true));
    if (edit) await edit(screen);
    await view.unmount();
    // Let the discard reach storage.
    await act(() => new Promise((r) => setTimeout(r, 20)));
  };

  it('Blank then Back: the empty Untitled script is soft-deleted (restorable)', async () => {
    const remove = jest.spyOn(mockRepos.scripts, 'remove');
    const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await openAndLeave(s.id);
    expect(remove).toHaveBeenCalledWith(s.id);
    expect(await mockRepos.scripts.get(s.id)).toBeNull();
    await mockRepos.scripts.restore(s.id);
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: UNTITLED, body: '' });
  });

  it('a script with any text is never removed', async () => {
    const remove = jest.spyOn(mockRepos.scripts, 'remove');
    const typed = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await openAndLeave(typed.id, async (s) => void (await fireEvent.changeText(s.getByTestId('editor-body'), 'Hi')));
    const existing = await mockRepos.scripts.create({ title: 'Kept', body: 'Some text' });
    await openAndLeave(existing.id);
    const titled = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await openAndLeave(titled.id, async (s) => void (await fireEvent.changeText(s.getByTestId('editor-title'), 'My idea')));
    expect(remove).not.toHaveBeenCalled();
    expect(await mockRepos.scripts.get(typed.id)).toMatchObject({ body: 'Hi' });
    expect(await mockRepos.scripts.get(existing.id)).toMatchObject({ body: 'Some text' });
    expect(await mockRepos.scripts.get(titled.id)).toMatchObject({ title: 'My idea' });
  });

  it('the first-run step completes when a blank script gets text or a typed title, not when it is left untouched', async () => {
    const untouched = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await openAndLeave(untouched.id);
    expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
    const titled = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await openAndLeave(titled.id, async (s) => void (await fireEvent.changeText(s.getByTestId('editor-title'), 'My idea')));
    expect(useFirstRun.getState().flags.firstScriptCreated).toBe(true);
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    const typed = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await openAndLeave(typed.id, async (s) => void (await fireEvent.changeText(s.getByTestId('editor-body'), 'Hi')));
    expect(useFirstRun.getState().flags.firstScriptCreated).toBe(true);
  });

  it('an empty script with stored versions (Studio history) is kept: those versions are user text', async () => {
    const remove = jest.spyOn(mockRepos.scripts, 'remove');
    const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    await mockRepos.scripts.addVersion(s.id, 'my earlier draft', 'before_ai');
    await openAndLeave(s.id);
    expect(remove).not.toHaveBeenCalled();
    expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
  });

  // Back from the editor focuses Home or the Library while the discard is still on its way to storage,
  // so their focus load can list the script that is about to go (android-e2e job 151854530770, flow
  // 02-editor-undo-redo: an "Untitled script" row on Home after Create › Blank › Back). A list that
  // loaded before the discard landed must reload once it has.
  // Both stay mounted, as in the app (the list sits under the editor in the stack); unmounting the
  // editor is "leaving" it.
  it.each([
    ['Library', Library],
    ['Home', () => {
      require('../../state/settings').useSettings.getState().hydrate({ onboardingDone: true });
      const Screen = require('../index').default;
      return <Screen />;
    }],
  ])('%s, loaded before the discard reached storage, drops the discarded row', async (_name, List) => {
    const React = require('react');
    const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    const ListUnderEditor = () => {
      const [editorOpen, setEditorOpen] = React.useState(false);
      return (
        <>
          <List />
          {editorOpen ? <Editor /> : null}
          <TestButton testID="test-open-editor" onPress={() => setEditorOpen(true)} />
          <TestButton testID="test-leave-editor" onPress={() => setEditorOpen(false)} />
        </>
      );
    };
    await renderScreen(<ListUnderEditor />);
    expect(await screen.findByText(UNTITLED)).toBeTruthy();
    mockParams.id = s.id;
    await fireEvent.press(screen.getByTestId('test-open-editor'));
    await waitFor(() => expect(screen.getByTestId('editor-body').props.editable).toBe(true));
    await fireEvent.press(screen.getByTestId('test-leave-editor'));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(screen.queryByTestId('editor-body')).toBeNull();
    expect(await mockRepos.scripts.get(s.id)).toBeNull();
    await waitFor(() => expect(screen.queryByText(UNTITLED)).toBeNull());
  });

  // Bug hunt 2026-12-20: emptyAtLoad looked only at the text, so any older empty auto-titled script
  // (emptied on an earlier visit, starred, with takes, filed) was soft-deleted by opening it and going Back.
  describe('an older or kept empty script is never discarded', () => {
    const expectKept = async (id: string, remove: jest.SpyInstance) => {
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(id)).not.toBeNull();
    };

    it('emptied and saved on an earlier visit', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: 'old text' });
      await mockRepos.scripts.create({ title: 'Other', body: 'x' }); // the test clock moves on new ids
      await mockRepos.scripts.update(s.id, { body: '' });
      await openAndLeave(s.id);
      await expectKept(s.id, remove);
    });

    it('opened before and then filed into a folder from the Library', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const folder = await mockRepos.folders.create('Ideas');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await mockRepos.scripts.create({ title: 'Other', body: 'x' });
      await mockRepos.scripts.markOpened(s.id);
      // Moving is organization: it leaves updated_at as it was.
      await mockRepos.scripts.moveToFolder(s.id, folder.id);
      await openAndLeave(s.id);
      await expectKept(s.id, remove);
    });

    it('with takes', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
      await openAndLeave(s.id);
      await expectKept(s.id, remove);
    });

    it('starred', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await mockRepos.scripts.update(s.id, { favorite: true });
      await openAndLeave(s.id);
      await expectKept(s.id, remove);
    });

    it('filed into a folder from the editor', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const folder = await mockRepos.folders.create('Ideas');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await openAndLeave(s.id, async (sc) => {
        await fireEvent.press(sc.getByTestId('editor-folder-chip'));
        await fireEvent.press(await sc.findByTestId('folder-choice'));
        await waitFor(async () => expect((await mockRepos.scripts.get(s.id))?.folderId).toBe(folder.id));
      });
      await expectKept(s.id, remove);
    });

    it('a new blank script made inside a folder (Library + there) still goes', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const folder = await mockRepos.folders.create('Ideas');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '', folderId: folder.id });
      await openAndLeave(s.id);
      expect(remove).toHaveBeenCalledWith(s.id);
    });
  });

  // Bug hunt 2026-12-21: a kill skips the blur/unmount discard, and the first load had already
  // stamped last_opened_at, so emptyAtLoad (which required last_opened_at = created_at) kept the
  // empty "Untitled script" row forever. A never-saved row (updated_at = created_at) still goes.
  describe('a blank script left behind by a process kill', () => {
    /** The row as a kill leaves it: made, opened once (last_opened_at stamped later), never saved. */
    const leftByKill = async (input: { title: string; folderId?: string | null }) => {
      const s = await mockRepos.scripts.create({ body: '', ...input });
      await mockRepos.scripts.create({ title: 'Other', body: 'x' }); // the test clock moves on new ids
      await mockRepos.scripts.markOpened(s.id);
      const row = await mockRepos.scripts.get(s.id);
      expect(row?.updatedAt).toBe(row?.createdAt);
      expect(row?.lastOpenedAt).toBeGreaterThan(row!.createdAt);
      return s;
    };

    it('reopened after the kill, then Back: soft-deleted (restorable)', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await leftByKill({ title: UNTITLED });
      await openAndLeave(s.id);
      expect(remove).toHaveBeenCalledWith(s.id);
      expect(await mockRepos.scripts.get(s.id)).toBeNull();
      await mockRepos.scripts.restore(s.id);
      expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: UNTITLED, body: '' });
    });

    it('with a title of its own: kept', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await leftByKill({ title: 'My idea' });
      await openAndLeave(s.id);
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'My idea' });
    });

    it('in a folder: kept', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const folder = await mockRepos.folders.create('Ideas');
      const s = await leftByKill({ title: UNTITLED, folderId: folder.id });
      await openAndLeave(s.id);
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
    });

    it('with a take: kept', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await leftByKill({ title: UNTITLED });
      await mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
      await openAndLeave(s.id);
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
    });

    it('starred: kept', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await leftByKill({ title: UNTITLED });
      await mockRepos.scripts.update(s.id, { favorite: true });
      await openAndLeave(s.id);
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
    });

    it('emptied by the user (saved after it was made), then reopened: kept', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: 'old text' });
      await mockRepos.scripts.markOpened(s.id);
      await mockRepos.scripts.create({ title: 'Other', body: 'x' });
      await mockRepos.scripts.update(s.id, { body: '' });
      await mockRepos.scripts.create({ title: 'Other 2', body: 'y' });
      await mockRepos.scripts.markOpened(s.id);
      const row = await mockRepos.scripts.get(s.id);
      expect(row!.updatedAt).toBeGreaterThan(row!.createdAt);
      await openAndLeave(s.id);
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
    });
  });

  // Bug hunt 2026-12-21: emptyAtLoad was decided on the first load only. Create › Blank, type,
  // Record (Prepare is pushed over the editor, which stays mounted), save a take, come Back, clear
  // the text, Back: the script with a take was soft-deleted.
  describe('a blank script that gained takes or went forward on this visit', () => {
    const leaveForwardAndReturn = async (button: string, meanwhile: () => Promise<unknown>) => {
      await fireEvent.press(screen.getByTestId(button));
      await waitFor(() => expect(mockPush).toHaveBeenCalled());
      await blur();
      await meanwhile();
      await refocus();
      // The refocus re-reads the take count.
      await act(() => new Promise((r) => setTimeout(r, 20)));
    };

    it('Blank, type, Record, a take saved, Back, text cleared, Back: the script is kept', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await openAndLeave(s.id, async (sc) => {
        await fireEvent.changeText(sc.getByTestId('editor-body'), 'Hello there');
        await leaveForwardAndReturn('editor-record', () =>
          mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' }),
        );
        expect(mockPush).toHaveBeenCalledWith(`/prepare/${s.id}`);
        await fireEvent.changeText(sc.getByTestId('editor-body'), '');
        await blur();
      });
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
      expect(await mockRepos.recordings.countForScript(s.id)).toBe(1);
    });

    it('a take found on refocus keeps it even without going forward from this editor', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await openAndLeave(s.id, async () => {
        // Left untouched: discarded, then restored on the way back (B100). A take was saved meanwhile.
        await blur();
        await act(() => new Promise((r) => setTimeout(r, 20)));
        await mockRepos.recordings.add({ scriptId: s.id, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
        await refocus();
        await act(() => new Promise((r) => setTimeout(r, 20)));
        await blur();
      });
      expect(remove).toHaveBeenCalledTimes(1);
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
    });

    it('Record and back with no take, text cleared, Back: still kept (it went forward this visit)', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await openAndLeave(s.id, async (sc) => {
        await fireEvent.changeText(sc.getByTestId('editor-body'), 'Hello there');
        await leaveForwardAndReturn('editor-record', async () => {});
        await fireEvent.changeText(sc.getByTestId('editor-body'), '');
        await blur();
      });
      expect(remove).not.toHaveBeenCalled();
      expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
    });

    it('a truly untouched blank script still goes after a refocus with nothing new', async () => {
      const remove = jest.spyOn(mockRepos.scripts, 'remove');
      const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
      await openAndLeave(s.id, async () => {
        await blur();
        // Left and restored (B100), then back on the editor with nothing new: it goes again on Back.
        await refocus();
        await act(() => new Promise((r) => setTimeout(r, 20)));
        await blur();
      });
      expect(remove).toHaveBeenCalledWith(s.id);
      expect(await mockRepos.scripts.get(s.id)).toBeNull();
    });
  });

  it('an existing script the user emptied is kept (only scripts that were empty when opened go)', async () => {
    const remove = jest.spyOn(mockRepos.scripts, 'remove');
    const s = await mockRepos.scripts.create({ title: UNTITLED, body: 'old text' });
    await openAndLeave(s.id, async (sc) => void (await fireEvent.changeText(sc.getByTestId('editor-body'), '')));
    expect(remove).not.toHaveBeenCalled();
    expect(await mockRepos.scripts.get(s.id)).not.toBeNull();
  });
});

// Bug hunt 2026-12-21: clearing the title stored '' (blank rows on Home and in the Library) and kept
// a Blank script the user typed a title into and then cleared.
describe('Clearing the title returns to the automatic title', () => {
  const UNTITLED = 'Untitled script';
  const open = async (id: string) => {
    mockParams.id = id;
    const view = await renderScreen(<Editor />);
    await waitFor(() => expect(screen.getByTestId('editor-body').props.editable).toBe(true));
    return view;
  };
  const leave = async (view: { unmount: () => unknown }) => {
    await view.unmount();
    await act(() => new Promise((r) => setTimeout(r, 20)));
  };

  it('a cleared title is stored as the title from the first line, not blank', async () => {
    const s = await mockRepos.scripts.create({ title: 'My idea', body: 'Hello world\nmore' });
    const view = await open(s.id);
    await fireEvent.changeText(screen.getByTestId('editor-title'), '');
    // The field stays empty (its placeholder shows) while the user is editing it.
    expect(screen.getByTestId('editor-title').props.value).toBe('');
    await leave(view);
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'Hello world', body: 'Hello world\nmore' });
  });

  it('after clearing, the title follows the first line again', async () => {
    const s = await mockRepos.scripts.create({ title: 'My idea', body: 'Hello world' });
    const view = await open(s.id);
    await fireEvent.changeText(screen.getByTestId('editor-title'), '   ');
    await fireEvent.changeText(screen.getByTestId('editor-body'), 'Second draft');
    await leave(view);
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: 'Second draft', body: 'Second draft' });
  });

  it('Blank script: a title typed and then cleared, then Back, leaves no script', async () => {
    const s = await mockRepos.scripts.create({ title: UNTITLED, body: '' });
    const view = await open(s.id);
    await fireEvent.changeText(screen.getByTestId('editor-title'), 'My idea');
    await fireEvent.changeText(screen.getByTestId('editor-title'), '');
    await leave(view);
    expect(await mockRepos.scripts.get(s.id)).toBeNull();
  });

  it('a typed title is still stored verbatim', async () => {
    const s = await mockRepos.scripts.create({ title: 'My idea', body: 'Hello world' });
    const view = await open(s.id);
    await fireEvent.changeText(screen.getByTestId('editor-title'), ' Better name ');
    await leave(view);
    expect(await mockRepos.scripts.get(s.id)).toMatchObject({ title: ' Better name ', body: 'Hello world' });
  });
});
