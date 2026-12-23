/**
 * @jest-environment node
 */
/* B32: the Voice Follow trial names its exact size, and the setup screen explains why Voice Follow is
 * off once the free takes are used up. Real SQLite repositories. */
import { screen } from '@testing-library/react-native';

import { FREE_ACCESS, LIMITS } from '../../features/monetization/entitlements';
import { INITIAL_FIRST_RUN } from '../../features/onboarding/firstRun';
import { useAccess } from '../../state/access';
import { useFirstRun } from '../../state/firstRun';
import { useSettings } from '../../state/settings';
import { useSpeakingRate } from '../../state/speakingRate';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockParams: Record<string, string> = {};

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
    Redirect: () => null,
    Stack: { Screen: () => null },
  };
});

const USED_UP = 'You’ve used your 10 free Voice Follow takes. Voice Follow is part of Pro; Timed and Manual stay free.';

async function openPrepare() {
  const s = await mockRepos.scripts.create({ title: 'T', body: 'Hello world' });
  mockParams.id = s.id;
  const Prepare = require('../prepare/[id]').default;
  await renderScreen(<Prepare />);
  await screen.findByText('150 words/min');
}

beforeEach(async () => {
  mockRepos = await createRepos();
  for (const k of Object.keys(mockParams)) delete mockParams[k];
  useSettings.getState().hydrate({ onboardingDone: true });
  useSettings.getState().setPrompter({ mode: 'timed', wpm: 150 });
  useSpeakingRate.getState().reset();
  useFirstRun.getState().hydrate({ ...INITIAL_FIRST_RUN, firstScriptCreated: true, firstTakeRecorded: true });
  useAccess.setState({ loaded: true, access: FREE_ACCESS, usage: { voiceFollowSessionsUsed: 0 } });
});

describe('Voice Follow trial copy', () => {
  it('the first-visit tip names the exact number of free takes', async () => {
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    await openPrepare();
    expect(screen.getByTestId('setup-tip')).toBeTruthy();
    expect(screen.getByText(`Prefer hands-free? Try Voice Follow free for ${LIMITS.freeVoiceFollowSessions} takes.`)).toBeTruthy();
  });

  it('explains that the free takes are used up when the trial is over', async () => {
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openPrepare();
    expect(screen.getByTestId('prepare-voice-trial-used')).toHaveTextContent(USED_UP);
    expect(screen.queryByText(/free Voice Follow takes? left/)).toBeNull();
  });

  it('says nothing about the trial to a Pro user', async () => {
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' }, usage: { voiceFollowSessionsUsed: 99 } });
    await openPrepare();
    expect(screen.queryByTestId('prepare-voice-trial-used')).toBeNull();
    expect(screen.queryByText(/free Voice Follow takes? left/)).toBeNull();
  });

  it('does not claim the trial is over before purchases have loaded', async () => {
    useAccess.setState({ loaded: false, usage: { voiceFollowSessionsUsed: 99 } });
    await openPrepare();
    expect(screen.queryByTestId('prepare-voice-trial-used')).toBeNull();
  });

  // After Settings > Privacy > Delete all my data the first-run flags reset but usage counters stay.
  it('the first-visit tip names the takes that remain, not the full trial', async () => {
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    useAccess.setState({ usage: { voiceFollowSessionsUsed: 7 } });
    await openPrepare();
    expect(screen.getByTestId('setup-tip')).toBeTruthy();
    expect(screen.getByText('Prefer hands-free? Try Voice Follow free for 3 takes.')).toBeTruthy();
    expect(screen.getByText('3 free Voice Follow takes left')).toBeTruthy();
  });

  it('the first-visit tip uses the singular for the last free take', async () => {
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions - 1 } });
    await openPrepare();
    expect(screen.getByText('Prefer hands-free? Try Voice Follow free for 1 take.')).toBeTruthy();
  });

  it('the first-visit tip offers no free takes once they are used up', async () => {
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openPrepare();
    expect(screen.getByTestId('setup-tip')).toBeTruthy();
    expect(screen.queryByText(/Try Voice Follow free/)).toBeNull();
  });

  it('the first-visit tip offers no free takes to a Pro user', async () => {
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    useAccess.setState({ access: { ...FREE_ACCESS, isPro: true, source: 'subscription' } });
    await openPrepare();
    expect(screen.getByTestId('setup-tip')).toBeTruthy();
    expect(screen.queryByText(/Try Voice Follow free/)).toBeNull();
  });

  it('shows the remaining count while the trial lasts', async () => {
    useAccess.setState({ usage: { voiceFollowSessionsUsed: 3 } });
    await openPrepare();
    expect(screen.getByText('7 free Voice Follow takes left')).toBeTruthy();
    expect(screen.queryByTestId('prepare-voice-trial-used')).toBeNull();
  });
});

/* F5: nothing on the setup screen leads to the paywall where Voice Follow cannot run. */
describe('Setup where Voice Follow cannot run', () => {
  afterEach(() => jest.restoreAllMocks());

  it('offers no Voice Follow choice, trial tip or used-up note, even with the free takes used', async () => {
    jest.spyOn(require('../../services/deviceSupport').support, 'voiceFollow').mockReturnValue({ ok: false, reason: 'os_too_old' });
    useFirstRun.getState().hydrate(INITIAL_FIRST_RUN);
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openPrepare();
    expect(screen.queryByTestId('mode-voice')).toBeNull();
    expect(screen.queryByTestId('prepare-voice-trial-used')).toBeNull();
    expect(screen.queryByText(/Try Voice Follow free/)).toBeNull();
    expect(require('expo-router').router.push).not.toHaveBeenCalled();
  });
});

/* B97: choosing Voice Follow with the free takes used up is reported once, with the screen. */
describe('Voice Follow gate event', () => {
  it('reports voice_follow_gate_hit from the setup screen and opens the paywall', async () => {
    const { fireEvent } = require('@testing-library/react-native');
    const { setAnalyticsEnabled, setAnalyticsSink } = require('../../services/analytics');
    const events: { name: string }[] = [];
    setAnalyticsSink((e: { name: string }) => events.push(e));
    setAnalyticsEnabled(true);
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openPrepare();
    await fireEvent.press(screen.getByTestId('mode-voice'));
    expect(require('expo-router').router.push).toHaveBeenCalledWith('/paywall?trigger=voiceFollow');
    expect(events.filter((e) => e.name === 'voice_follow_gate_hit').map(({ t: _t, ...rest }: { t?: number; name: string }) => rest)).toEqual([
      { name: 'voice_follow_gate_hit', screen: 'prepare' },
    ]);
  });

  it('opens one paywall for a double tap on Voice Follow', async () => {
    const { act, fireEvent } = require('@testing-library/react-native');
    useAccess.setState({ usage: { voiceFollowSessionsUsed: LIMITS.freeVoiceFollowSessions } });
    await openPrepare();
    const push = require('expo-router').router.push as jest.Mock;
    push.mockClear();
    const voice = screen.getByTestId('mode-voice');
    await act(async () => {
      fireEvent.press(voice);
      fireEvent.press(voice);
    });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(push.mock.calls.filter(([p]: [string]) => String(p).startsWith('/paywall'))).toHaveLength(1);
  });
});
