import * as StoreReview from 'expo-store-review';
import { AppState } from 'react-native';

import { REVIEW_PROMPT_KEY } from '../../features/monetization/reviewPrompt';
import { setAnalyticsEnabled, setAnalyticsSink } from '../analytics';
import { noteExportForReview } from '../storeReview';

const mockStore = new Map<string, unknown>();
const mockKv = {
  get: jest.fn(async (k: string, fallback: unknown) => (mockStore.has(k) ? mockStore.get(k) : fallback)),
  set: jest.fn(async (k: string, v: unknown) => void mockStore.set(k, v)),
};
jest.mock('../db', () => ({ getRepositories: async () => ({ kv: mockKv }) }));

const available = StoreReview.isAvailableAsync as jest.Mock;
const request = StoreReview.requestReview as jest.Mock;
let mockAppState = 'active';
Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => mockAppState });

describe('noteExportForReview', () => {
  let events: { name: string }[];
  beforeEach(() => {
    mockStore.clear();
    mockAppState = 'active';
    available.mockResolvedValue(true);
    request.mockClear();
    events = [];
    setAnalyticsSink((e) => events.push(e));
    setAnalyticsEnabled(true);
  });
  afterEach(() => setAnalyticsEnabled(false));

  it('asks once on the third export, then not on the fourth', async () => {
    await noteExportForReview(1000);
    await noteExportForReview(2000);
    expect(request).not.toHaveBeenCalled();
    await noteExportForReview(3000);
    expect(request).toHaveBeenCalledTimes(1);
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 3, asks: [3000] });
    expect(events.map((e) => e.name)).toEqual(['review_prompt_requested']);
    await noteExportForReview(4000);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('keeps counting without asking where the store dialog is unavailable', async () => {
    available.mockResolvedValue(false);
    for (let i = 0; i < 4; i++) await noteExportForReview(i);
    expect(request).not.toHaveBeenCalled();
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 4, asks: [] });
  });

  it('never throws when the dialog fails', async () => {
    mockStore.set(REVIEW_PROMPT_KEY, { exports: 2, asks: [] });
    request.mockRejectedValueOnce(new Error('boom'));
    await expect(noteExportForReview(5)).resolves.toBeUndefined();
    // The ask still counts, so a broken dialog is not retried on every export.
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 3, asks: [5] });
  });

  // An export that finishes after the app left the foreground: requestReview throws or does
  // nothing there, so asking would only use up one of the lifetime asks and start the long wait.
  it('counts an export made in the background without asking, and asks on a later foreground export', async () => {
    mockStore.set(REVIEW_PROMPT_KEY, { exports: 2, asks: [] });
    mockAppState = 'background';
    await noteExportForReview(10);
    expect(request).not.toHaveBeenCalled();
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 3, asks: [] });
    expect(events).toEqual([]);
    mockAppState = 'active';
    await noteExportForReview(20);
    expect(request).toHaveBeenCalledTimes(1);
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 4, asks: [20] });
  });

  it('does not ask when the app leaves the foreground while the store is being checked', async () => {
    mockStore.set(REVIEW_PROMPT_KEY, { exports: 2, asks: [] });
    available.mockImplementationOnce(async () => {
      mockAppState = 'background';
      return true;
    });
    await noteExportForReview(10);
    expect(request).not.toHaveBeenCalled();
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 3, asks: [] });
    expect(events).toEqual([]);
  });

  it.each(['inactive', 'unknown'])('does not ask while the app is %s', async (state) => {
    mockStore.set(REVIEW_PROMPT_KEY, { exports: 2, asks: [] });
    mockAppState = state;
    await noteExportForReview(10);
    expect(request).not.toHaveBeenCalled();
    expect(mockStore.get(REVIEW_PROMPT_KEY)).toEqual({ exports: 3, asks: [] });
  });
});
