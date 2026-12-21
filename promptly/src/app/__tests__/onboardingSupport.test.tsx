/* Welcome screen promises only what this build and device do (launch build review 2026-12-13). */
import { act, screen } from '@testing-library/react-native';

import { renderScreen } from './testUtils';

const mockSupport = { burnIn: true, voiceFollow: true, captions: true, captionsReason: 'os_too_old' };
const res = (ok: boolean, reason = 'os_too_old') => (ok ? { ok: true } : { ok: false, reason });
jest.mock('../../services/deviceSupport', () => ({
  support: {
    burnIn: () => (mockSupport.burnIn ? { ok: true } : { ok: false, reason: 'flag_off' }),
    voiceFollow: () => res(mockSupport.voiceFollow),
    captions: () => res(mockSupport.captions, mockSupport.captionsReason),
  },
}));
jest.mock('../../services/analytics', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } }));

const Onboarding = require('../onboarding').default;

beforeEach(() => {
  mockSupport.burnIn = true;
  mockSupport.voiceFollow = true;
  mockSupport.captions = true;
  mockSupport.captionsReason = 'os_too_old';
});

describe('Onboarding', () => {
  it('reads as today when every feature works', async () => {
    await renderScreen(<Onboarding />);
    expect(screen.getByText('Write or paste a script, read it while you record, and export with captions — all on your phone.')).toBeTruthy();
    expect(screen.getByText('Follows your voice as you speak')).toBeTruthy();
    expect(screen.getByText('Captions and SRT, made on your device')).toBeTruthy();
  });

  it('promises an SRT file, not a captioned video, without burn-in', async () => {
    mockSupport.burnIn = false;
    await renderScreen(<Onboarding />);
    expect(screen.queryByText(/export with captions/)).toBeNull();
    expect(screen.getByText('Write or paste a script, read it while you record, and export your video with an SRT caption file — all on your phone.')).toBeTruthy();
    expect(screen.getByText('Captions made on your device, exported as an SRT file')).toBeTruthy();
  });

  it('leaves out Voice Follow and captions where the device cannot run them', async () => {
    mockSupport.burnIn = false;
    mockSupport.voiceFollow = false;
    mockSupport.captions = false;
    await renderScreen(<Onboarding />);
    expect(screen.queryByText('Follows your voice as you speak')).toBeNull();
    expect(screen.queryByText(/SRT/)).toBeNull();
    expect(screen.queryByText(/[Cc]aption/)).toBeNull();
    expect(screen.getByText('Write or paste a script, read it while you record, and export your video — all on your phone.')).toBeTruthy();
    expect(screen.getByText('Teleprompter over your camera — never in your video')).toBeTruthy();
  });

  it('adds the captions promise once the recognizer comes back, even where Voice Follow never works', async () => {
    // Voice Follow is a permanent no (os_too_old); captions wait on the recognizer (no_recognizer).
    jest.useFakeTimers();
    try {
      mockSupport.voiceFollow = false;
      mockSupport.captions = false;
      mockSupport.captionsReason = 'no_recognizer';
      await renderScreen(<Onboarding />);
      expect(screen.queryByText('Captions and SRT, made on your device')).toBeNull();
      mockSupport.captions = true;
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      expect(screen.getByText('Captions and SRT, made on your device')).toBeTruthy();
      expect(screen.queryByText('Follows your voice as you speak')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
