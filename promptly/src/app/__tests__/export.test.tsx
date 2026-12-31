/**
 * @jest-environment node
 */
/* Export: cancelling a caption burn-in is not an export failure. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockDeleted: string[] = [];
let mockProgress: ((p: number) => void) | undefined;
const mockJob: { resolve?: (uri: string) => void; reject?: (e: Error) => void; cancel: jest.Mock; started: number } = { cancel: jest.fn(), started: 0 };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/files', () => ({
  recordingFile: (name: string) => ({ uri: `file:///docs/${name}`, exists: true }),
  exportsDir: () => ({ uri: 'file:///cache/exports' }),
}));
let mockBurnInOk = true;
let mockBurnInReason = 'flag_off';
let mockVoiceFollowOk = true;
let mockCaptionsOk = true;
jest.mock('../../services/deviceSupport', () => ({
  support: {
    captions: () => (mockCaptionsOk ? { ok: true } : { ok: false, reason: 'os_too_old' }),
    burnIn: () => (mockBurnInOk ? { ok: true } : { ok: false, reason: mockBurnInReason }),
    voiceFollow: () => (mockVoiceFollowOk ? { ok: true } : { ok: false, reason: 'os_too_old' }),
  },
}));
jest.mock('../../services/nativeMedia', () => ({
  PromptlyMedia: {
    burnInCaptions: (_uri: string, _cues: unknown, _style: unknown, onProgress: (p: number) => void) => {
      mockProgress = onProgress;
      mockJob.started++;
      return {
        id: 'job1',
        promise: new Promise<string>((resolve, reject) => ((mockJob.resolve = resolve), (mockJob.reject = reject))),
        cancel: mockJob.cancel,
      };
    },
  },
}));
jest.mock('expo-file-system', () => ({
  File: class {
    mockUri: string;
    constructor(mockPath: string) {
      this.mockUri = mockPath;
    }
    get uri() {
      return this.mockUri;
    }
    delete() {
      mockDeleted.push(this.mockUri);
    }
    async write() {}
  },
}));
jest.mock('expo-media-library', () => ({ getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn(), Asset: { create: jest.fn() } }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => mockParams,
}));

/** The native module rejects a cancelled job like this (code differs per platform). */
const cancelledError = (code: string) => Object.assign(new Error('Export cancelled'), { code });

beforeEach(async () => {
  mockRepos = await createRepos();
  mockBurnInOk = true;
  mockBurnInReason = 'flag_off';
  mockVoiceFollowOk = true;
  mockCaptionsOk = true;
  mockJob.cancel.mockClear();
  mockJob.started = 0;
  mockDeleted.length = 0;
  jest.mocked(require('expo-sharing').shareAsync).mockClear();
  // Photos access never asked yet, unless a test says otherwise.
  require('expo-media-library').getPermissionsAsync.mockReset().mockResolvedValue({ granted: false, canAskAgain: true });
  require('expo-media-library').requestPermissionsAsync.mockClear();
  const r = await mockRepos.recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 4000, width: null, height: null, status: 'ready' });
  await mockRepos.recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hello' }] as never, 'clean');
  mockParams.id = r.id;
});

describe('Export', () => {
  it.each(['Cancelled', 'ERR_CANCELLED'])('shows no error after the user cancels the burn-in (%s)', async (code) => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await fireEvent.press(await screen.findByLabelText('Cancel'));
    expect(mockJob.cancel).toHaveBeenCalled();
    mockJob.reject!(cancelledError(code));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-status')).toBeNull();
  });

  it('still reports a real failure', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await screen.findByTestId('export-progress');
    mockJob.reject!(Object.assign(new Error('boom'), { code: 'ERR_EXPORT_FAILED' }));
    await waitFor(() => expect(screen.getByTestId('export-status')).toBeTruthy());
  });

  describe('a burn-in interrupted by leaving the app', () => {
    const interrupted = 'Rendering stopped when Camfident left the screen. Your original take is safe. Keep Camfident open while captions are rendered, then try again.';
    const failed = 'Export failed. Your original take is safe. Try again.';
    let appState: ReturnType<typeof captureAppState>;
    beforeEach(() => (appState = captureAppState()));
    afterEach(() => appState.restore());

    it.each(['Interrupted', 'ERR_INTERRUPTED'])('says rendering stopped when the job reports %s', async (code) => {
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.reject!(Object.assign(new Error('Export interrupted'), { code })));
      expect((await screen.findByTestId('export-status')).props.children).toBe(interrupted);
    });

    it('says rendering stopped when the app left the screen during the render, then the job failed', async () => {
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await appState.background();
      // Not cancelled: Android can finish the render in the background.
      expect(mockJob.cancel).not.toHaveBeenCalled();
      await appState.active();
      await act(async () => mockJob.reject!(Object.assign(new Error('boom'), { code: 'ERR_EXPORT_FAILED' })));
      expect((await screen.findByTestId('export-status')).props.children).toBe(interrupted);
      // The listener is gone once the render ended.
      expect(appState.count()).toBe(0);
    });

    it('keeps the generic failure when the app stayed open', async () => {
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.reject!(Object.assign(new Error('boom'), { code: 'ERR_EXPORT_FAILED' })));
      expect((await screen.findByTestId('export-status')).props.children).toBe(failed);
    });

    it('keeps the generic failure when the render finished and the share sheet then failed', async () => {
      require('expo-sharing').shareAsync.mockRejectedValueOnce(new Error('share failed'));
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await appState.background();
      await appState.active();
      await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
      expect((await screen.findByTestId('export-status')).props.children).toBe(failed);
    });

    it('does not carry a background from an earlier render into the next one', async () => {
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await appState.background();
      await appState.active();
      await act(async () => mockJob.reject!(Object.assign(new Error('boom'), { code: 'ERR_EXPORT_FAILED' })));
      await screen.findByTestId('export-status');
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.reject!(Object.assign(new Error('boom'), { code: 'ERR_EXPORT_FAILED' })));
      expect((await screen.findByTestId('export-status')).props.children).toBe(failed);
    });
  });

  it('shares nothing when the burn-in finishes just as the user cancels', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await fireEvent.press(await screen.findByLabelText('Cancel'));
    mockJob.resolve!('file:///cache/exports/captioned.mp4');
    await new Promise((r) => setTimeout(r, 20));
    expect(require('expo-sharing').shareAsync).not.toHaveBeenCalled();
    expect(screen.queryByTestId('export-status')).toBeNull();
  });

  it('hides Cancel once the burn-in is done, while the save to Photos can no longer be stopped', async () => {
    const ml = require('expo-media-library');
    let grant!: (v: { granted: boolean }) => void;
    ml.requestPermissionsAsync.mockReturnValue(new Promise((r) => (grant = r)));
    ml.Asset.create.mockResolvedValue({});
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await screen.findByTestId('export-progress');
    await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
    // The permission prompt is open: no progress bar, no Cancel that would not stop the save.
    expect(screen.queryByTestId('export-progress')).toBeNull();
    expect(screen.queryByLabelText('Cancel')).toBeNull();
    await act(async () => grant({ granted: true }));
    await waitFor(() => expect(ml.Asset.create).toHaveBeenCalledWith('file:///cache/exports/captioned.mp4'));
    await screen.findByTestId('export-status');
  });

  it('starts one export for a quick double tap', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    const share = await screen.findByTestId('export-share-video');
    await act(async () => {
      fireEvent.press(share);
      fireEvent.press(share);
    });
    await screen.findByTestId('export-progress');
    expect(mockJob.started).toBe(1);
    // Settle the job so the screen is idle before the next test.
    await act(async () => mockJob.reject!(cancelledError('Cancelled')));
  });

  it('deletes the captioned copy once it is in Photos, and a bookkeeping failure is not an export failure', async () => {
    const ml = require('expo-media-library');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
    ml.Asset.create.mockResolvedValue({});
    jest.spyOn(mockRepos.recordings, 'markSavedToLibrary').mockRejectedValueOnce(new Error('db busy'));
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await screen.findByTestId('export-progress');
    mockJob.resolve!('file:///cache/exports/captioned_1.mp4');
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Saved', { exact: false }));
    expect(mockDeleted).toEqual(['file:///cache/exports/captioned_1.mp4']);
  });

  it('offers Open Settings when Photos access was denied for good, not when it can still be asked', async () => {
    const { Linking } = require('react-native');
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    const ml = require('expo-media-library');
    const Export = require('../export/[id]').default;
    // No captions burned in, so the permission is asked right away.
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Photos', { exact: false }));
    expect(screen.queryByTestId('export-open-settings')).toBeNull();
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    await fireEvent.press(screen.getByTestId('export-save-photos'));
    await fireEvent.press(await screen.findByTestId('export-open-settings'));
    expect(openSettings).toHaveBeenCalled();
  });

  it('clears an earlier error once the SRT is shared', async () => {
    const ml = require('expo-media-library');
    // No burn-in, so the Photos permission is asked right away while the captions stay for the SRT.
    mockBurnInOk = false;
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Photos', { exact: false }));
    await fireEvent.press(screen.getByTestId('export-share-srt'));
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId('export-status')).toBeNull());
  });

  // Bug hunt: deleting every cue and saving stores [], which is "no captions", not captions.
  it('treats captions saved empty as no captions: no SRT, no burn-in', async () => {
    await mockRepos.recordings.saveCaptions(mockParams.id!, [], 'clean');
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByText('Add captions first to export an SRT file.')).toBeTruthy();
    expect(screen.getByTestId('export-share-srt')).toBeDisabled();
    expect(screen.queryByTestId('export-copy-captions')).toBeNull();
    expect(screen.queryByTestId('export-burn-in')).toBeNull();
    await fireEvent.press(screen.getByTestId('export-share-video'));
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalledWith('file:///docs/take.mp4', expect.anything()));
    expect(mockJob.started).toBe(0);
  });

  // iOS takes are .mov: declared as MP4, expo-sharing would hand over a copy renamed to take.mov.mp4.
  it.each([
    ['take.mov', { mimeType: 'video/quicktime', UTI: 'com.apple.quicktime-movie' }],
    ['take2.mp4', { mimeType: 'video/mp4', UTI: 'public.mpeg-4' }],
  ])('shares %s with the type of the file', async (fileName, type) => {
    const r = await mockRepos.recordings.add({ scriptId: null, fileName, durationMs: 4000, width: null, height: null, status: 'ready' });
    mockParams.id = r.id;
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalledWith(`file:///docs/${fileName}`, type));
  });

  // Bug hunt: captions stored with every text cleared shared a 0-byte SRT, said "Caption text
  // copied" with nothing copied and turned burn-in on with nothing to draw.
  it('treats captions saved with blank text as no captions: no SRT, no copy, no burn-in', async () => {
    await mockRepos.recordings.saveCaptions(
      mockParams.id!,
      [
        { id: 'c1', startMs: 0, endMs: 1000, text: '' },
        { id: 'c2', startMs: 1000, endMs: 2000, text: '   ' },
      ],
      'clean',
    );
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByText('Add captions first to export an SRT file.')).toBeTruthy();
    expect(screen.getByTestId('export-share-srt')).toBeDisabled();
    expect(screen.queryByTestId('export-copy-captions')).toBeNull();
    expect(screen.queryByTestId('export-burn-in')).toBeNull();
    await fireEvent.press(screen.getByTestId('export-share-video'));
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalledWith('file:///docs/take.mp4', expect.anything()));
    expect(mockJob.started).toBe(0);
  });

  it('says the take no longer exists for an unknown id (instead of a blank screen)', async () => {
    mockParams.id = 'gone';
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByText('This take no longer exists.')).toBeTruthy();
    // The sheet draws its own title (the native iOS sheet header covered the first line).
    expect(screen.getByRole('header', { name: 'Export' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('export-not-found-back'));
    expect(require('expo-router').router.back).toHaveBeenCalled();
  });

  it('keeps a shared captioned copy (the receiving app may still read it)', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await screen.findByTestId('export-progress');
    mockJob.resolve!('file:///cache/exports/captioned_2.mp4');
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalled());
    expect(mockDeleted).toEqual([]);
  });

  // On iOS, expo-sharing (SharingModule.swift, prepareShareUrl/declaredContentType) lets a declared
  // UTI win over the file name: when the UTI's preferred extension differs from the file's, it
  // shares a hard link named `<name>.<ext>`. public.plain-text prefers `txt`, so the SRT reached
  // the receiving app as `<name>.srt.txt`, which editors and posting apps do not take as captions.
  it('shares the SRT under its own .srt name (no public.plain-text UTI)', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-srt'));
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalledTimes(1));
    // The file name itself (`srtFileName`, ending in .srt) is covered in takeFiles tests.
    const [, opts] = jest.mocked(require('expo-sharing').shareAsync).mock.calls[0] as [string, { mimeType?: string; UTI?: string }];
    expect(opts.mimeType).toBe('application/x-subrip');
    expect(opts.UTI).not.toBe('public.plain-text');
    expect(opts.UTI).toBeUndefined();
  });

  it('a progress event after Cancel does not bring the progress bar back', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await fireEvent.press(await screen.findByLabelText('Cancel'));
    await act(async () => mockProgress!(0.6));
    expect(screen.queryByTestId('export-progress')).toBeNull();
  });
});

// Bug hunt: the render uses the burn-in choice made when the export started, so flipping the
// switch mid-render changed nothing (and the export_completed captions flag disagreed with it).
describe('Export: the "With captions" switch during a render', () => {
  it('is locked while the burn-in runs and unlocked once the export is done', async () => {
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect((await screen.findByTestId('export-burn-in')).props.disabled).toBeFalsy();
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await screen.findByTestId('export-progress');
    const locked = screen.getByTestId('export-burn-in');
    expect(locked.props.disabled).toBe(true);
    expect(locked.props.accessibilityState).toEqual(expect.objectContaining({ disabled: true }));
    await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('export-burn-in').props.disabled).toBeFalsy());
  });

  it('a ListRow switch without disabled stays usable', async () => {
    const { ListRow } = require('../../components/ListRow');
    const onChange = jest.fn();
    await renderScreen(<ListRow testID="row" title="Row" toggle={{ value: false, onChange }} />);
    const row = await screen.findByTestId('row');
    expect(row.props.disabled).toBeFalsy();
    expect(row.props.accessibilityState?.disabled).toBeFalsy();
    fireEvent(row, 'valueChange', true);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

// Bug hunt: where captions cannot be made (Android below 13, no on-device recognizer, missing
// native module, captions off), the take screen offers no Add captions, so Export must not point there.
describe('Export: a device that cannot make captions', () => {
  it('shows no SRT button and no "add captions" hint for a take without captions', async () => {
    mockCaptionsOk = false;
    await mockRepos.recordings.saveCaptions(mockParams.id!, [], 'clean');
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByTestId('export-share-video')).toBeTruthy();
    expect(screen.queryByTestId('export-share-srt')).toBeNull();
    expect(screen.queryByText('Add captions first to export an SRT file.')).toBeNull();
    expect(screen.queryByTestId('export-copy-captions')).toBeNull();
  });

  it('keeps the disabled SRT button and the hint where captions can be made', async () => {
    await mockRepos.recordings.saveCaptions(mockParams.id!, [], 'clean');
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByText('Add captions first to export an SRT file.')).toBeTruthy();
    expect(screen.getByTestId('export-share-srt')).toBeDisabled();
  });

  it('still shares the SRT of a take that already has captions (e.g. restored from a backup)', async () => {
    mockCaptionsOk = false;
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    const srt = await screen.findByTestId('export-share-srt');
    expect(srt).not.toBeDisabled();
    expect(screen.getByTestId('export-copy-captions')).toBeTruthy();
    expect(screen.queryByText('Add captions first to export an SRT file.')).toBeNull();
    await fireEvent.press(srt);
    await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalledWith(expect.anything(), { mimeType: 'application/x-subrip' }));
  });
});

// Launch build review 2026-12-13: burn-in is off for the whole production build, not for this phone.
describe('Export: captions that cannot go into the video', () => {
  it('says so without blaming the device when the build has burn-in off', async () => {
    mockBurnInOk = false;
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByText('Videos are exported without captions. Share the SRT file to add them in your editing or posting app.')).toBeTruthy();
    expect(screen.queryByText(/on this device/)).toBeNull();
  });

  it('keeps the device wording when the native module is missing', async () => {
    mockBurnInOk = false;
    mockBurnInReason = 'native_module_missing';
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    expect(await screen.findByText('Captions can’t be added to the video on this device. Export the SRT file instead.')).toBeTruthy();
  });
});

describe('Export: upgrade moment after the first export', () => {
  const { useFirstRun } = require('../../state/firstRun');
  const { useAccess } = require('../../state/access');
  const { INITIAL_FIRST_RUN } = require('../../features/onboarding/firstRun');
  const { FREE_ACCESS } = require('../../features/monetization/entitlements');
  const { setAnalyticsEnabled, setAnalyticsSink } = require('../../services/analytics');
  let events: { name: string; step?: string }[] = [];

  beforeEach(() => {
    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
    useAccess.setState({ access: FREE_ACCESS });
    events = [];
    setAnalyticsSink((e: { name: string }) => events.push(e));
    setAnalyticsEnabled(true);
  });
  afterEach(() => setAnalyticsEnabled(false));

  const exportSrt = async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-srt'));
  };

  // F7: Pro is unlimited Voice Follow only, so the note never sells caption styles.
  it('names only unlimited Voice Follow, even when burn-in works', async () => {
    await exportSrt();
    const card = await screen.findByTestId('export-upgrade-moment');
    expect(card).toHaveTextContent(/unlimited Voice Follow\./);
    expect(card).not.toHaveTextContent(/caption styles/);
  });

  it('does not sell caption styles when burn-in is off (launch build)', async () => {
    mockBurnInOk = false;
    try {
      await exportSrt();
      const card = await screen.findByTestId('export-upgrade-moment');
      expect(card).toHaveTextContent(/unlimited Voice Follow\./);
      expect(card).not.toHaveTextContent(/caption styles/);
    } finally {
      mockBurnInOk = true;
    }
  });

  it('skips the note on a device that cannot run Voice Follow, even with burn-in', async () => {
    mockVoiceFollowOk = false;
    await exportSrt();
    await waitFor(() => expect(useFirstRun.getState().flags.firstExport).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
  });

  it('skips the note when no Pro benefit works on the device (launch build, no Voice Follow)', async () => {
    mockVoiceFollowOk = false;
    mockBurnInOk = false;
    await exportSrt();
    await waitFor(() => expect(useFirstRun.getState().flags.firstExport).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
  });

  it('shows one calm note after the first export, never again', async () => {
    await exportSrt();
    expect(await screen.findByTestId('export-upgrade-moment')).toBeTruthy();
    expect(useFirstRun.getState().flags).toMatchObject({ firstExport: true, upgradeMomentSeen: true });
    expect(events.map((e) => e.step).filter(Boolean)).toEqual(['exported', 'upgrade_moment_shown']);
    await fireEvent.press(screen.getByTestId('export-upgrade-dismiss'));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
    expect(events.at(-1)).toMatchObject({ step: 'upgrade_moment_dismissed' });
    // A second export: nothing.
    await fireEvent.press(screen.getByTestId('export-share-srt'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
  });

  it('opens the paywall with its own trigger when asked', async () => {
    await exportSrt();
    await fireEvent.press(await screen.findByTestId('export-upgrade-open'));
    expect(require('expo-router').router.push).toHaveBeenCalledWith('/paywall?trigger=firstExport');
  });

  it('opens one paywall for a double tap on See Pro', async () => {
    await exportSrt();
    const push = require('expo-router').router.push as jest.Mock;
    push.mockClear();
    const open = await screen.findByTestId('export-upgrade-open');
    await act(async () => {
      fireEvent.press(open);
      fireEvent.press(open);
    });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(push.mock.calls.filter(([p]: [string]) => String(p).startsWith('/paywall'))).toHaveLength(1);
  });

  // The sheet can be closed while the save or the share sheet is still open: the note was never seen.
  describe('when the sheet is closed before the export finishes', () => {
    const { REVIEW_PROMPT_KEY } = require('../../features/monetization/reviewPrompt');
    const reviewExports = async () => ((await mockRepos.kv.get(REVIEW_PROMPT_KEY, null)) as { exports: number } | null)?.exports ?? 0;

    it('a Photos save that lands after the sheet closed keeps the note for a later export', async () => {
      const ml = require('expo-media-library');
      ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
      let saved!: (v: unknown) => void;
      ml.Asset.create.mockReturnValueOnce(new Promise((r) => (saved = r)));
      const Export = require('../export/[id]').default;
      const view = await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-save-photos'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
      await waitFor(() => expect(ml.Asset.create).toHaveBeenCalled());
      await view.unmount();
      await act(async () => saved({}));
      await waitFor(() => expect(useFirstRun.getState().flags.firstExport).toBe(true));
      expect(useFirstRun.getState().flags.upgradeMomentSeen).toBe(false);
      expect(events.map((e) => e.step)).not.toContain('upgrade_moment_shown');
      // The export happened: it still counts toward the rating prompt.
      await waitFor(async () => expect(await reviewExports()).toBe(1));
    });

    it('a share that ends after the sheet closed keeps the note for a later export', async () => {
      let shared!: () => void;
      require('expo-sharing').shareAsync.mockReturnValueOnce(new Promise<void>((r) => (shared = r)));
      const Export = require('../export/[id]').default;
      const view = await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
      await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalled());
      await view.unmount();
      await act(async () => shared());
      await waitFor(() => expect(useFirstRun.getState().flags.firstExport).toBe(true));
      expect(useFirstRun.getState().flags.upgradeMomentSeen).toBe(false);
      expect(events.map((e) => e.step)).not.toContain('upgrade_moment_shown');
      // A share is not a verified export (the sheet may have been closed without sharing): it does
      // not count toward the rating prompt.
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(await reviewExports()).toBe(0);
    });

    it('still shows the note when the Photos save lands while the sheet is open', async () => {
      const ml = require('expo-media-library');
      ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
      ml.Asset.create.mockResolvedValueOnce({});
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-save-photos'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
      expect(await screen.findByTestId('export-upgrade-moment')).toBeTruthy();
      expect(useFirstRun.getState().flags).toMatchObject({ firstExport: true, upgradeMomentSeen: true });
      expect(events.map((e) => e.step)).toContain('upgrade_moment_shown');
      // One ask per moment: the export is not counted toward a rating prompt on top of the note.
      expect(await reviewExports()).toBe(0);
    });

    /** A first export by share that ends after the sheet was closed. */
    const firstExportAfterClose = async () => {
      let shared!: () => void;
      require('expo-sharing').shareAsync.mockReturnValueOnce(new Promise<void>((r) => (shared = r)));
      const Export = require('../export/[id]').default;
      const view = await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-share-video'));
      await screen.findByTestId('export-progress');
      await act(async () => mockJob.resolve!('file:///cache/exports/captioned.mp4'));
      await waitFor(() => expect(require('expo-sharing').shareAsync).toHaveBeenCalled());
      await view.unmount();
      await act(async () => shared());
      await waitFor(() => expect(useFirstRun.getState().flags.firstExport).toBe(true));
    };
    const shownEvents = () => events.filter((e) => e.step === 'upgrade_moment_shown');

    it('shows the skipped note on the next export made with the sheet open, once', async () => {
      await firstExportAfterClose();
      expect(shownEvents()).toHaveLength(0);
      // The skipped note is remembered on the device, not only in memory.
      await waitFor(async () => expect(await mockRepos.kv.get('firstRun.upgradeMomentPending', false)).toBe(true));

      await exportSrt();
      expect(await screen.findByTestId('export-upgrade-moment')).toBeTruthy();
      expect(useFirstRun.getState().flags.upgradeMomentSeen).toBe(true);
      expect(shownEvents()).toHaveLength(1);

      // A third export: the note is used up.
      await fireEvent.press(screen.getByTestId('export-upgrade-dismiss'));
      await fireEvent.press(screen.getByTestId('export-share-srt'));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
      expect(shownEvents()).toHaveLength(1);
    });

    it('does not show the skipped note to a user who has Pro by the next export', async () => {
      await firstExportAfterClose();
      useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
      await exportSrt();
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
      expect(shownEvents()).toHaveLength(0);
    });

    it('Delete all forgets a skipped note', async () => {
      const { USAGE_KEY_PREFIX } = require('../../storage/repositories');
      const { loadFirstRun } = require('../../features/onboarding/firstRun');
      await firstExportAfterClose();
      await waitFor(async () => expect((await loadFirstRun(mockRepos.kv)).upgradeMomentPending).toBe(true));
      // What Delete all does to the first-run flags (settings/privacy.tsx).
      await mockRepos.kv.clearAllExcept([USAGE_KEY_PREFIX]);
      useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
      expect((await loadFirstRun(mockRepos.kv)).upgradeMomentPending).toBe(false);
      expect(useFirstRun.getState().flags.upgradeMomentPending).toBe(false);
    });
  });

  it('a first export seen normally shows the note on that export only, not on the next', async () => {
    await exportSrt();
    expect(await screen.findByTestId('export-upgrade-moment')).toBeTruthy();
    await screen.unmount();
    expect(useFirstRun.getState().flags.upgradeMomentPending).toBe(false);
    await exportSrt();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
    expect(events.filter((e) => e.step === 'upgrade_moment_shown')).toHaveLength(1);
  });

  it('is never shown to a Pro user, on the first export or later', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    await exportSrt();
    await new Promise((r) => setTimeout(r, 20));
    await screen.unmount();
    expect(useFirstRun.getState().flags).toMatchObject({ firstExport: true, upgradeMomentPending: false });
    await exportSrt();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
    expect(events.filter((e) => e.step === 'upgrade_moment_shown')).toHaveLength(0);
  });

  it('is not shown to Pro users or after an earlier export', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    await exportSrt();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('export-upgrade-moment')).toBeNull();
  });
});

/* B97: export and Photos-permission funnel events, one per action, enum-only. */
describe('Export: funnel events', () => {
  const { setAnalyticsEnabled, setAnalyticsSink } = require('../../services/analytics');
  let events: Record<string, unknown>[] = [];
  beforeEach(() => {
    events = [];
    setAnalyticsSink((e: Record<string, unknown>) => events.push(e));
    setAnalyticsEnabled(true);
  });
  afterEach(() => setAnalyticsEnabled(false));
  const named = (n: string) => events.filter((e) => e.name === n).map(({ t: _t, ...rest }) => rest);

  it('a video saved to Photos reports the Photos permission answer and the destination', async () => {
    const ml = require('expo-media-library');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
    ml.Asset.create.mockResolvedValue({});
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await screen.findByTestId('export-progress');
    mockJob.resolve!('file:///cache/exports/captioned_3.mp4');
    await waitFor(() => expect(named('export_completed')).toHaveLength(1));
    expect(named('export_completed')).toEqual([{ name: 'export_completed', captions: true, kind: 'video', destination: 'photos' }]);
    expect(named('permission_result')).toEqual([{ name: 'permission_result', permission: 'photos', granted: true }]);
  });

  it('a denied Photos permission is reported once and nothing is exported', async () => {
    const ml = require('expo-media-library');
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await waitFor(() => expect(screen.getByTestId('export-status')).toBeTruthy());
    expect(named('permission_result')).toEqual([{ name: 'permission_result', permission: 'photos', granted: false }]);
    expect(named('export_completed')).toEqual([]);
  });

  // Only a prompt the app showed has an answer to report: not an already granted access, and not a
  // denial for good that the request answers without a dialog.
  it('two saves in a row report the Photos prompt once, and the second save does not ask again', async () => {
    const ml = require('expo-media-library');
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
    let granted = false;
    ml.getPermissionsAsync.mockImplementation(async () => ({ granted, canAskAgain: !granted }));
    ml.requestPermissionsAsync.mockImplementation(async () => {
      granted = true;
      return { granted: true, canAskAgain: false };
    });
    ml.Asset.create.mockResolvedValue({});
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await waitFor(() => expect(named('export_completed')).toHaveLength(1));
    await fireEvent.press(screen.getByTestId('export-save-photos'));
    await waitFor(() => expect(named('export_completed')).toHaveLength(2));
    expect(named('permission_result')).toEqual([{ name: 'permission_result', permission: 'photos', granted: true }]);
    expect(ml.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(ml.getPermissionsAsync).toHaveBeenCalledWith(true);
  });

  it('a Photos permission denied for good reports nothing (the request answers without a dialog)', async () => {
    const ml = require('expo-media-library');
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
    ml.getPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: false });
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await screen.findByTestId('export-open-settings');
    expect(ml.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(named('permission_result')).toEqual([]);
  });

  it('shared video and SRT report the share destination', async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await screen.findByTestId('export-progress');
    mockJob.resolve!('file:///cache/exports/captioned_4.mp4');
    await waitFor(() => expect(named('export_completed')).toHaveLength(1));
    await fireEvent.press(screen.getByTestId('export-share-srt'));
    await waitFor(() => expect(named('export_completed')).toHaveLength(2));
    expect(named('export_completed')).toEqual([
      { name: 'export_completed', captions: true, kind: 'video', destination: 'share' },
      { name: 'export_completed', captions: true, kind: 'srt', destination: 'share' },
    ]);
    expect(named('permission_result')).toEqual([]);
  });
});

// Bug hunt (review-prompt-verified-exports): expo-sharing resolves shareAsync even when the user
// closes the share sheet without sharing, so only a save to Photos (Asset.create succeeded) is a
// verified export that counts toward the store rating ask.
describe('Export: store review prompt counts only verified exports', () => {
  const { useFirstRun } = require('../../state/firstRun');
  const { INITIAL_FIRST_RUN } = require('../../features/onboarding/firstRun');
  const { REVIEW_PROMPT_KEY } = require('../../features/monetization/reviewPrompt');
  const { setAnalyticsEnabled, setAnalyticsSink } = require('../../services/analytics');
  let events: { name: string }[] = [];
  const reviewState = () => mockRepos.kv.get<unknown>(REVIEW_PROMPT_KEY, null);

  beforeEach(() => {
    // The first export and its upgrade note are behind us: nothing else takes the moment.
    useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstExport: true, upgradeMomentSeen: true });
    events = [];
    setAnalyticsSink((e: { name: string }) => events.push(e));
    setAnalyticsEnabled(true);
  });
  afterEach(() => setAnalyticsEnabled(false));

  it('a resolved video share leaves the review prompt state unchanged', async () => {
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-video'));
    await waitFor(() => expect(events.filter((e) => e.name === 'export_completed')).toHaveLength(1));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(await reviewState()).toBeNull();
  });

  it('a resolved SRT share leaves the review prompt state unchanged', async () => {
    jest.mocked(require('expo-sharing').shareAsync).mockResolvedValue(undefined);
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-share-srt'));
    await waitFor(() => expect(events.filter((e) => e.name === 'export_completed')).toHaveLength(1));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(await reviewState()).toBeNull();
  });

  it('a save to Photos counts toward the review prompt', async () => {
    const ml = require('expo-media-library');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
    ml.Asset.create.mockResolvedValue({});
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
    await waitFor(async () => expect(await reviewState()).toEqual({ exports: 1, asks: [] }));
  });
});

// Bug hunt (android-photos-permission): on Android 11+ expo-media-library inserts the app's own
// video into MediaStore with no permission check (AssetModernFactory), while requestPermissionsAsync(true)
// still asks for the broad WRITE_EXTERNAL_STORAGE on API 30-32, whose denial blocked the save
// with export.photosPermission. Android 10 (AssetLegacyFactory) does need the permission.
describe('Export: Photos permission by platform (photosPermission)', () => {
  const { Platform } = require('react-native');
  const originalOS = Platform.OS;
  const originalVersion = Platform.Version;
  const setOS = (os: 'ios' | 'android', version: number | string) => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    Object.defineProperty(Platform, 'Version', { value: version, configurable: true });
  };
  let ml: { requestPermissionsAsync: jest.Mock; Asset: { create: jest.Mock } };
  beforeEach(async () => {
    ml = require('expo-media-library');
    ml.requestPermissionsAsync.mockReset();
    ml.Asset.create.mockReset();
    // No captions, so the save starts right away without a burn-in.
    await mockRepos.recordings.saveCaptions(mockParams.id!, [] as never, 'clean');
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    Object.defineProperty(Platform, 'Version', { value: originalVersion, configurable: true });
  });

  const saveToPhotos = async () => {
    const Export = require('../export/[id]').default;
    await renderScreen(<Export />);
    await fireEvent.press(await screen.findByTestId('export-save-photos'));
  };

  it('saves on Android 12 (API 31) without asking for the storage permission', async () => {
    setOS('android', 31);
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    ml.Asset.create.mockResolvedValue({});
    await saveToPhotos();
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Saved to your Gallery'));
    expect(ml.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(ml.Asset.create).toHaveBeenCalledWith('file:///docs/take.mp4');
  });

  it('still asks on Android 10 (API 29), where the save needs it', async () => {
    setOS('android', 29);
    ml.requestPermissionsAsync.mockResolvedValue({ granted: false, canAskAgain: true });
    await saveToPhotos();
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Allow storage access to save your video.'));
    expect(ml.requestPermissionsAsync).toHaveBeenCalledWith(true);
    expect(ml.Asset.create).not.toHaveBeenCalled();
  });

  it('names the Gallery on the Android save button and status, Photos on iOS', async () => {
    setOS('android', 33);
    ml.Asset.create.mockResolvedValue({});
    await saveToPhotos();
    expect(screen.getByTestId('export-save-photos')).toHaveTextContent(/Save to Gallery$/);
    await waitFor(() => expect(screen.getByTestId('export-saved-before')).toHaveTextContent(/Already saved to Gallery$/));
    expect(screen.queryByText(/Photos/)).toBeNull();
  });

  it('names Photos on the iOS save button', async () => {
    setOS('ios', '18.0');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
    ml.Asset.create.mockResolvedValue({});
    await saveToPhotos();
    expect(screen.getByTestId('export-save-photos')).toHaveTextContent(/Save to Photos$/);
    await waitFor(() => expect(screen.getByTestId('export-saved-before')).toHaveTextContent(/Already saved to Photos$/));
    expect(screen.queryByText(/Gallery/)).toBeNull();
  });

  it('still asks on iOS', async () => {
    setOS('ios', '18.0');
    ml.requestPermissionsAsync.mockResolvedValue({ granted: true });
    ml.Asset.create.mockResolvedValue({});
    await saveToPhotos();
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Saved to your Photos'));
    expect(ml.requestPermissionsAsync).toHaveBeenCalledWith(true);
  });

  it('a failed save on Android 12 shows the export failure', async () => {
    setOS('android', 31);
    ml.Asset.create.mockRejectedValue(new Error('insert failed'));
    await saveToPhotos();
    await waitFor(() => expect(screen.getByTestId('export-status')).toHaveTextContent('Export failed. Your original take is safe. Try again.'));
    expect(ml.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});

// VoiceOver hears the status only through useAnnounce, which skips an unchanged message.
describe('Export: copy caption text', () => {
  it('announces a second copy too (the status is cleared before each copy)', async () => {
    const { AccessibilityInfo, Platform } = require('react-native');
    const clipboard = require('expo-clipboard');
    // The copy settles on a later tick, as on a device: the cleared status renders in between.
    jest.mocked(clipboard.setStringAsync).mockClear().mockImplementation(() => new Promise((r) => setTimeout(() => r(true), 10)));
    const os = Platform.OS;
    Platform.OS = 'ios';
    const said = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    said.mockClear();
    const copied = () => said.mock.calls.filter(([m]) => m === 'Caption text copied. Paste it into your post description.');
    try {
      const Export = require('../export/[id]').default;
      await renderScreen(<Export />);
      await fireEvent.press(await screen.findByTestId('export-copy-captions'));
      await waitFor(() => expect(copied()).toHaveLength(1));
      await fireEvent.press(screen.getByTestId('export-copy-captions'));
      await waitFor(() => expect(copied()).toHaveLength(2));
      expect(clipboard.setStringAsync).toHaveBeenCalledTimes(2);
    } finally {
      Platform.OS = os;
      said.mockRestore();
    }
  });
});

/** Captures AppState listeners so a test can send the app to the background. */
function captureAppState() {
  const { AppState } = require('react-native');
  const listeners = new Set<(s: string) => void>();
  const original = AppState.addEventListener;
  AppState.addEventListener = (e: string, h: (s: string) => void) => {
    if (e === 'change') listeners.add(h);
    return { remove: () => listeners.delete(h) };
  };
  const send = (s: string) => act(async () => [...listeners].forEach((l) => l(s)));
  return {
    background: () => send('background'),
    active: () => send('active'),
    count: () => listeners.size,
    restore: () => (AppState.addEventListener = original),
  };
}
