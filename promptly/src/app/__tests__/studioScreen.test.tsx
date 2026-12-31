/**
 * @jest-environment node
 */
/* AI Studio screen: apply once, cancel on leave, clear errors (real SQLite, mocked AI service). */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router } from 'expo-router';

import { useSettings } from '../../state/settings';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};
const mockRunStudio = jest.fn();
const mockAi = { on: true };

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('../../services/ai', () => ({
  ...jest.requireActual('../../services/ai'),
  aiAvailable: () => mockAi.on,
  runStudio: (...a: unknown[]) => mockRunStudio(...a),
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useIsFocused: () => true,
  Stack: { Screen: () => null },
}));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  mockRunStudio.mockReset();
  mockAi.on = true;
  jest.mocked(router.back).mockClear();
  jest.mocked(router.push).mockClear();
  useSettings.getState().hydrate({ onboardingDone: true, aiConsent: true });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

describe('Studio', () => {
  it('applies a draft once even when "Use this draft" is tapped twice', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'original' });
    Object.assign(mockParams, { scriptId: s.id, tool: 'improve' });
    mockRunStudio.mockResolvedValue({ text: 'improved', remaining: 4 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await waitFor(() => expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByLabelText('Generate'));
    const use = await screen.findByLabelText('Use this draft');
    await act(async () => {
      fireEvent.press(use);
      fireEvent.press(use);
    });
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('improved');
    expect((await mockRepos.scripts.listVersions(s.id)).map((v) => v.source)).toEqual(['improve', 'before_ai']);
  });

  it('lists every stored version, so the pre-AI original stays restorable after many applies', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'ORIGINAL TEXT' });
    // Six applies, with an edit before each later one, store two rows each (before_ai + draft): the
    // original is the 12th, oldest row. (Without the edits a before_ai row would repeat the draft above it.)
    let prev = 'ORIGINAL TEXT';
    for (let i = 1; i <= 6; i++) {
      await mockRepos.scripts.addVersion(s.id, i === 1 ? prev : `${prev} edited`, 'before_ai');
      prev = `draft ${i}`;
      await mockRepos.scripts.addVersion(s.id, prev, 'improve');
    }
    await mockRepos.scripts.update(s.id, { body: prev });
    Object.assign(mockParams, { scriptId: s.id });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    expect(await screen.findByText('ORIGINAL TEXT')).toBeTruthy();
    const restores = screen.getAllByLabelText('Restore');
    expect(restores).toHaveLength(12);
    await fireEvent.press(restores[11]!);
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('ORIGINAL TEXT');
  });

  it('cancels a Generate request when the screen closes and opens no paywall', async () => {
    let signal: AbortSignal | undefined;
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockImplementation(
      (_req: unknown, sig: AbortSignal) =>
        new Promise((_r, reject) => {
          signal = sig;
          sig.addEventListener('abort', () => reject(new AiError('aborted')));
        }),
    );
    const Studio = require('../studio').default;
    const view = await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Morning routine');
    await fireEvent.press(screen.getByLabelText('Generate'));
    await waitFor(() => expect(signal).toBeDefined());
    await view.unmount();
    expect(signal!.aborted).toBe(true);
    await act(async () => {});
    expect(router.push).not.toHaveBeenCalled();
  });

  // Bug hunt 2026-12-20: edit tools sent the hidden default platform and tone ('tiktok', 'friendly').
  it.each([
    ['improve', { platform: undefined, tone: undefined }],
    ['shorten', { platform: undefined, tone: undefined }],
    ['tone', { platform: undefined, tone: 'friendly' }],
    ['platform', { platform: 'tiktok', tone: undefined }],
    ['hook', { platform: 'tiktok', tone: undefined }],
  ])('%s sends only the platform and tone it shows a picker for', async (tool, want) => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'original' });
    Object.assign(mockParams, { scriptId: s.id, tool });
    mockRunStudio.mockResolvedValue({ text: 'x', remaining: 4 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await waitFor(() => expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByLabelText('Generate'));
    await waitFor(() => expect(mockRunStudio).toHaveBeenCalled());
    expect(mockRunStudio.mock.calls[0][0]).toMatchObject({ tool, ...want });
  });

  // Bug hunt: Create > Blank -> AI Studio enabled Run on an empty script; the local check then said
  // "Please check the fields" on a screen with no fields. Run stays off and says why; nothing is sent.
  it.each(['', '   \n  '])('an edit tool on an empty script (%j) keeps Run off, says why, and sends nothing', async (body) => {
    const s = await mockRepos.scripts.create({ title: 'T', body });
    Object.assign(mockParams, { scriptId: s.id, tool: 'improve' });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    expect(await screen.findByText('This script is empty. Add some text to it first.')).toBeTruthy();
    expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(mockRunStudio).not.toHaveBeenCalled();
    expect(screen.queryByText('Please check the fields and try again.')).toBeNull();
  });

  it('an edit tool on a script with text enables Run and shows no empty-script hint', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'Some words' });
    Object.assign(mockParams, { scriptId: s.id, tool: 'shorten' });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await waitFor(() => expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBeFalsy());
    expect(screen.queryByText('This script is empty. Add some text to it first.')).toBeNull();
  });

  it('a new script from a generated draft completes the first-run "write" step', async () => {
    const { useFirstRun } = require('../../state/firstRun');
    const { INITIAL_FIRST_RUN } = require('../../features/onboarding/firstRun');
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    mockRunStudio.mockResolvedValue({ text: 'A fresh draft', remaining: 4 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Morning routine');
    await fireEvent.press(screen.getByLabelText('Generate'));
    await fireEvent.press(await screen.findByLabelText('Use this draft'));
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(useFirstRun.getState().flags.firstScriptCreated).toBe(true);
  });

  it('says retrying will not help when the AI declines', async () => {
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('refused'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText(/can’t help with this request/)).toBeTruthy();
  });
});

describe('Studio results and quota (bug hunt round 3)', () => {
  afterEach(() => {
    const { useAccess } = require('../../state/access');
    const { FREE_ACCESS } = require('../../features/monetization/entitlements');
    useAccess.getState().setAccess(FREE_ACCESS);
    useAccess.setState({ proGrantedAt: null });
  });

  it('a hook with no alternatives still offers "Use this opening" for the returned hook', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'the body' });
    Object.assign(mockParams, { scriptId: s.id, tool: 'hook' });
    mockRunStudio.mockResolvedValue({ text: 'Stop scrolling.', alternatives: [], remaining: 4 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await waitFor(() => expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByLabelText('Generate'));
    await fireEvent.press(await screen.findByLabelText('Use this opening'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect((await mockRepos.scripts.get(s.id))?.body).toMatch(/^Stop scrolling\./);
  });

  it('a used-up quota opens the paywall for a free user', async () => {
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('quota_exceeded'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText('You’ve used your AI requests for now.')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith('/paywall?trigger=general');
  });

  it('a double tap on Generate with a used-up quota opens one paywall', async () => {
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('quota_exceeded'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    const generate = screen.getByLabelText('Generate');
    await act(async () => {
      fireEvent.press(generate);
      fireEvent.press(generate);
    });
    expect(await screen.findByText('You’ve used your AI requests for now.')).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(jest.mocked(router.push).mock.calls.filter(([p]) => String(p).startsWith('/paywall'))).toHaveLength(1);
  });

  it('a subscriber who used this month’s AI requests is told they renew, with no paywall selling Lifetime', async () => {
    const { useAccess } = require('../../state/access');
    useAccess.getState().setAccess({ isPro: true, source: 'subscription', productId: 'promptly_pro_monthly', expiresAt: '2027-01-20T00:00:00Z', willRenew: true, billingIssue: false });
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('quota_exceeded'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText(/renew at the start of next month/)).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a Lifetime owner who used the one-time AI credits is told so, with no dead-end paywall', async () => {
    const { useAccess } = require('../../state/access');
    useAccess.getState().setAccess({ isPro: true, source: 'lifetime', productId: 'promptly_lifetime', expiresAt: null, willRenew: false, billingIssue: false });
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('quota_exceeded'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText(/one-time AI script credits included with Camfident Lifetime/)).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  // Bug hunt: the server keeps a free entitlement for 30 s after a 402. A user who bought Pro from the
  // quota paywall and retried at once got quota_exceeded again and was told the allowance was used up.
  const SUBSCRIBER = { isPro: true, source: 'subscription', productId: 'promptly_pro_monthly', expiresAt: '2027-01-20T00:00:00Z', willRenew: true, billingIssue: false };
  const quotaAfterGrant = async (access: object, grantedAgoMs: number | null) => {
    const { useAccess } = require('../../state/access');
    useAccess.getState().setAccess(access);
    useAccess.setState({ proGrantedAt: grantedAgoMs === null ? null : Date.now() - grantedAgoMs });
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('quota_exceeded'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
  };

  it('a quota error right after buying Pro says the plan is activating, with no paywall', async () => {
    await quotaAfterGrant(SUBSCRIBER, 5_000);
    expect(await screen.findByText('Your Pro plan is activating. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByText(/renew at the start of next month/)).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a quota error right after restoring Lifetime also says the plan is activating', async () => {
    await quotaAfterGrant({ isPro: true, source: 'lifetime', productId: 'promptly_lifetime', expiresAt: null, willRenew: false, billingIssue: false }, 30_000);
    expect(await screen.findByText('Your Pro plan is activating. Try again in a moment.')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a quota error more than a minute after buying keeps the used-up message', async () => {
    await quotaAfterGrant(SUBSCRIBER, 61_000);
    expect(await screen.findByText(/renew at the start of next month/)).toBeTruthy();
    expect(screen.queryByText('Your Pro plan is activating. Try again in a moment.')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a free user (access not Pro) still gets the paywall even with a recent grant time', async () => {
    const { FREE_ACCESS } = require('../../features/monetization/entitlements');
    await quotaAfterGrant(FREE_ACCESS, 5_000);
    expect(await screen.findByText('You’ve used your AI requests for now.')).toBeTruthy();
    expect(screen.queryByText('Your Pro plan is activating. Try again in a moment.')).toBeNull();
    expect(router.push).toHaveBeenCalledWith('/paywall?trigger=general');
  });

  it('a daily AI cap says it resets tomorrow (not "wait a moment"), with no paywall', async () => {
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('daily_limit'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText('Daily AI limit reached. It resets tomorrow.')).toBeTruthy();
    expect(screen.queryByText('Too many requests. Please wait a moment.')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a spent daily AI budget says try again tomorrow (not "something went wrong"), with no paywall', async () => {
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('busy_today'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText('AI Studio is at capacity today. Try again tomorrow.')).toBeTruthy();
    expect(screen.queryByText('Something went wrong on our side. Please try again.')).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a short-lived rate limit still asks to wait a moment', async () => {
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValue(new AiError('rate_limited'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Something');
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText('Too many requests. Please wait a moment.')).toBeTruthy();
  });
});

// Bug hunt: run() cleared the result before the request, so a failed Regenerate (timeout, offline,
// quota -> paywall) lost the only copy of the previous draft. It now stays until a new one arrives.
describe('Regenerate keeps the previous draft when it fails', () => {
  afterEach(() => {
    const { useAccess } = require('../../state/access');
    const { FREE_ACCESS } = require('../../features/monetization/entitlements');
    useAccess.getState().setAccess(FREE_ACCESS);
  });

  async function showImproveDraft() {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'original' });
    Object.assign(mockParams, { scriptId: s.id, tool: 'improve' });
    mockRunStudio.mockResolvedValueOnce({ text: 'FIRST DRAFT', remaining: 0 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await waitFor(() => expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByText('FIRST DRAFT')).toBeTruthy();
    return s;
  }

  it('a timed-out Regenerate keeps the draft on screen and "Use this draft" still applies it', async () => {
    const s = await showImproveDraft();
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValueOnce(new AiError('timeout'));
    await fireEvent.press(screen.getByLabelText('Regenerate'));
    expect(await screen.findByText('The AI took too long to respond. Please try again.')).toBeTruthy();
    expect(screen.getByText('FIRST DRAFT')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Use this draft'));
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect((await mockRepos.scripts.get(s.id))?.body).toBe('FIRST DRAFT');
  });

  it('a used-up quota on Regenerate opens the paywall and the draft is still there after it', async () => {
    await showImproveDraft();
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValueOnce(new AiError('quota_exceeded'));
    await fireEvent.press(screen.getByLabelText('Regenerate'));
    expect(await screen.findByText('You’ve used your AI requests for now.')).toBeTruthy();
    expect(router.push).toHaveBeenCalledWith('/paywall?trigger=general');
    // Back from the paywall: the screen stayed mounted, so the draft must still be there.
    expect(screen.getByText('FIRST DRAFT')).toBeTruthy();
    expect(screen.getByLabelText('Use this draft').props.accessibilityState?.disabled).toBeFalsy();
  });

  it('while a new draft is on its way the previous one cannot be applied, and the new one replaces it', async () => {
    await showImproveDraft();
    let finish: (v: unknown) => void = () => {};
    mockRunStudio.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    await fireEvent.press(screen.getByLabelText('Regenerate'));
    await waitFor(() => expect(screen.getByLabelText('Use this draft').props.accessibilityState?.disabled).toBe(true));
    expect(screen.getByLabelText('Regenerate').props.accessibilityState?.disabled).toBe(true);
    await act(async () => finish({ text: 'SECOND DRAFT', remaining: 0 }));
    expect(await screen.findByText('SECOND DRAFT')).toBeTruthy();
    expect(screen.queryByText('FIRST DRAFT')).toBeNull();
    expect(screen.getByLabelText('Use this draft').props.accessibilityState?.disabled).toBeFalsy();
  });

  it('announces "Draft ready" for each new draft, and not again when a Regenerate fails', async () => {
    const { AccessibilityInfo } = require('react-native');
    // The react-native preset already mocks it, so the spy can carry calls from earlier tests.
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear();
    const ready = () => announce.mock.calls.filter(([m]) => m === 'Draft ready').length;
    await showImproveDraft();
    await waitFor(() => expect(ready()).toBe(1));
    mockRunStudio.mockResolvedValueOnce({ text: 'SECOND DRAFT', remaining: 0 });
    await fireEvent.press(screen.getByLabelText('Regenerate'));
    expect(await screen.findByText('SECOND DRAFT')).toBeTruthy();
    await waitFor(() => expect(ready()).toBe(2));
    const { AiError } = jest.requireActual('../../services/ai');
    mockRunStudio.mockRejectedValueOnce(new AiError('timeout'));
    await fireEvent.press(screen.getByLabelText('Regenerate'));
    expect(await screen.findByText('The AI took too long to respond. Please try again.')).toBeTruthy();
    expect(ready()).toBe(2);
    announce.mockRestore();
  });

  it('while a new opening is on its way the previous "Use this opening" is off', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'the body' });
    Object.assign(mockParams, { scriptId: s.id, tool: 'hook' });
    mockRunStudio.mockResolvedValueOnce({ text: 'Stop scrolling.', alternatives: [], remaining: 3 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await waitFor(() => expect(screen.getByLabelText('Generate').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByLabelText('Generate'));
    expect(await screen.findByLabelText('Use this opening')).toBeTruthy();
    const { AiError } = jest.requireActual('../../services/ai');
    let fail: (e: unknown) => void = () => {};
    mockRunStudio.mockImplementationOnce(() => new Promise((_r, reject) => (fail = reject)));
    await fireEvent.press(screen.getByLabelText('Regenerate'));
    await waitFor(() => expect(screen.getByLabelText('Use this opening').props.accessibilityState?.disabled).toBe(true));
    await act(async () => fail(new AiError('offline')));
    await waitFor(() => expect(screen.getByLabelText('Use this opening').props.accessibilityState?.disabled).toBeFalsy());
    expect(screen.getByText('Stop scrolling.')).toBeTruthy();
  });
});

describe('Version history (AI off)', () => {
  beforeEach(() => {
    mockAi.on = false;
  });
  afterEach(() => jest.restoreAllMocks());

  it('a failed load shows the error and Retry (not "No versions"), logs it, and Retry lists the versions', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'current' });
    await mockRepos.scripts.addVersion(s.id, 'OLDER TEXT', 'manual');
    Object.assign(mockParams, { scriptId: s.id });
    jest.spyOn(mockRepos.scripts, 'listVersions').mockRejectedValueOnce(new Error('SQLITE_IOERR'));
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeTruthy();
    expect(screen.queryByText('No earlier versions of this script yet.')).toBeNull();
    const { diagnosticsLog } = require('../../services/diagnosticsLog');
    expect(diagnosticsLog.entries().at(-1)).toMatchObject({ source: 'storage', code: 'versions_load_failed', message: 'SQLITE_IOERR' });

    await fireEvent.press(screen.getByTestId('studio-load-retry'));
    expect(await screen.findByText('OLDER TEXT')).toBeTruthy();
    expect(screen.queryByText('Something went wrong. Please try again.')).toBeNull();
  });

  it('restoring a version with the current text closes without writing a version or moving "Last edited"', async () => {
    const s = await mockRepos.scripts.create({ title: 'T', body: 'CURRENT TEXT' });
    await mockRepos.scripts.addVersion(s.id, 'CURRENT TEXT', 'improve');
    await mockRepos.scripts.addVersion(s.id, 'NEWER TEXT', 'manual');
    const before = await mockRepos.scripts.get(s.id);
    const update = jest.spyOn(mockRepos.scripts, 'update');
    Object.assign(mockParams, { scriptId: s.id });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    expect(await screen.findByText('CURRENT TEXT')).toBeTruthy();
    // Newest first: the second row holds the current text.
    await fireEvent.press(screen.getAllByLabelText('Restore')[1]!);
    await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
    expect(update).not.toHaveBeenCalled();
    expect(await mockRepos.scripts.get(s.id)).toEqual(before);
    expect((await mockRepos.scripts.listVersions(s.id)).map((v) => v.body)).toEqual(['NEWER TEXT', 'CURRENT TEXT']);
  });
});

describe('Report this draft (mail app)', () => {
  const { Linking } = require('react-native');
  const Clipboard = require('expo-clipboard');
  const { config } = require('../../services/config');
  let openURL: jest.SpyInstance;

  beforeEach(() => {
    openURL = jest.spyOn(Linking, 'openURL');
    jest.mocked(Clipboard.setStringAsync).mockClear();
  });
  afterEach(() => openURL.mockRestore());

  async function showDraft() {
    mockRunStudio.mockResolvedValue({ text: 'A fresh draft', remaining: 4 });
    const Studio = require('../studio').default;
    await renderScreen(<Studio />);
    await fireEvent.changeText(screen.getByLabelText('What is the video about?'), 'Morning routine');
    await fireEvent.press(screen.getByLabelText('Generate'));
    await screen.findByLabelText('Use this draft');
  }

  it('says the email app is open only once the mail app has opened', async () => {
    openURL.mockResolvedValue(undefined);
    await showDraft();
    await fireEvent.press(screen.getByLabelText('Report this draft'));
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(String(openURL.mock.calls[0]![0])).toMatch(/^mailto:/);
    expect(await screen.findByText('Your email app is open. Describe the problem and send the email.')).toBeTruthy();
    expect(screen.queryByTestId('studio-contact-fallback')).toBeNull();
  });

  it('shows the support address with a Copy button, and no reported text, when no mail app can open', async () => {
    openURL.mockRejectedValue(new Error('No Activity found to handle Intent'));
    await showDraft();
    await fireEvent.press(screen.getByLabelText('Report this draft'));
    expect(await screen.findByTestId('studio-contact-fallback')).toBeTruthy();
    expect(screen.getByText(config.supportEmail)).toBeTruthy();
    expect(screen.queryByText('Your email app is open. Describe the problem and send the email.')).toBeNull();
    await fireEvent.press(screen.getByTestId('studio-copy-address'));
    await waitFor(() => expect(Clipboard.setStringAsync).toHaveBeenCalledWith(config.supportEmail));
    expect(await screen.findByText('Address copied.')).toBeTruthy();
  });
});
