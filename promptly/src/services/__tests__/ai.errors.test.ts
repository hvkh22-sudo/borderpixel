/**
 * @jest-environment node
 */
/*
 * Client AI error mapping with a mocked fetch. No network and no AI_ENABLED change: the proxy URL
 * and the Studio flag are mocked for this file only.
 */
import type { StudioRequest } from '../../features/ai-script-studio/studio';
import type { IntegrityTransport } from '../integrity';
import { AiError, aiAvailable, fetchAiBalance, runStudio } from '../ai';
import { DEFAULT_OVERRIDES, useDiagnosticsOverrides } from '../diagnosticsOverrides';

const mockIntegrity = { headersFor: jest.fn(), reset: jest.fn() };
const mockUser = { id: 'user1' as string | null };
const mockConfig = { aiBaseUrl: 'https://ai.test', aiStudio: true };

jest.mock('../config', () => {
  const actual = jest.requireActual('../config');
  return {
    ...actual,
    config: new Proxy(actual.config, { get: (t, k) => (k === 'aiBaseUrl' ? mockConfig.aiBaseUrl : t[k]) }),
    flags: new Proxy(actual.flags, { get: (t, k) => (k === 'aiStudio' ? mockConfig.aiStudio : t[k]) }),
  };
});
jest.mock('../db', () => ({ getRepositories: () => Promise.reject(new Error('no db in this test')) }));
jest.mock('../purchases', () => ({ appUserId: async () => mockUser.id }));
jest.mock('../integrity', () => ({
  integrity: { headersFor: (...a: unknown[]) => mockIntegrity.headersFor(...a), reset: () => mockIntegrity.reset() },
}));

const req = { tool: 'generate', topic: 'Morning routine', durationSec: 30 } as StudioRequest;
const fetchMock = jest.fn();
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: unknown) => (e instanceof AiError ? e.code : `not AiError: ${(e as Error).name}`));
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const badJson = (status: number) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => {
    throw new SyntaxError('Unexpected token < in JSON');
  },
});

beforeEach(() => {
  mockConfig.aiBaseUrl = 'https://ai.test';
  mockConfig.aiStudio = true;
  mockUser.id = 'user1';
  mockIntegrity.headersFor.mockReset().mockResolvedValue({});
  mockIntegrity.reset.mockReset().mockResolvedValue(undefined);
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  useDiagnosticsOverrides.setState(DEFAULT_OVERRIDES);
});

afterEach(() => jest.useRealTimers());

describe('runStudio HTTP status mapping', () => {
  it.each([
    [401, { error: 'bad_user' }, 'unauthorized'],
    [403, { error: 'forbidden' }, 'unauthorized'],
    [402, { error: 'quota' }, 'quota_exceeded'],
    [429, { error: 'slow_down' }, 'rate_limited'],
    [429, { error: 'rate_limited' }, 'rate_limited'],
    [429, { error: 'daily_limit' }, 'daily_limit'],
    [503, { error: 'ai_disabled' }, 'server_error'],
    [503, { error: 'temporarily_unavailable' }, 'server_error'],
    [503, { error: 'busy_today' }, 'busy_today'],
    [500, {}, 'server_error'],
    [422, { error: 'unprocessable' }, 'server_error'],
    [400, { error: 'topic' }, 'invalid_request'],
  ])('maps %i %j to %s', async (status, body, expected) => {
    fetchMock.mockResolvedValue(reply(status, body));
    expect(await code(runStudio(req))).toBe(expected);
  });

  it('an empty script fails locally as script_required, before any request is sent', async () => {
    expect(await code(runStudio({ tool: 'improve', script: '  \n ' } as StudioRequest))).toBe('script_required');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(reply(400, { error: 'script_required' }));
    expect(await code(runStudio({ tool: 'improve', script: 'text' } as StudioRequest))).toBe('script_required');
  });

  it('keeps the server error name as the message (for the diagnostics log)', async () => {
    fetchMock.mockResolvedValue(reply(503, { error: 'ai_disabled' }));
    await expect(runStudio(req)).rejects.toMatchObject({ code: 'server_error', message: 'ai_disabled' });
  });

  it('does not reset the integrity key on a 403 that is not about integrity', async () => {
    fetchMock.mockResolvedValue(reply(403, { error: 'forbidden' }));
    await runStudio(req).catch(() => {});
    expect(mockIntegrity.reset).not.toHaveBeenCalled();
  });

  it('maps an error reply whose body is not JSON by its status alone', async () => {
    fetchMock.mockResolvedValue(badJson(429));
    expect(await code(runStudio(req))).toBe('rate_limited');
    fetchMock.mockResolvedValue(badJson(502));
    await expect(runStudio(req)).rejects.toMatchObject({ code: 'server_error', message: 'server_error' });
  });

  it('rejects (never resolves with garbage) when a 200 reply is not JSON; the Studio shows a server error', async () => {
    fetchMock.mockResolvedValue(badJson(200));
    // studio.tsx maps anything that is not an AiError to 'server_error'.
    expect(await code(runStudio(req))).toBe('not AiError: SyntaxError');
  });

  it('returns the parsed reply on success and sends the user id and integrity headers', async () => {
    mockIntegrity.headersFor.mockResolvedValue({ 'x-integrity-platform': 'android' });
    fetchMock.mockResolvedValue(reply(200, { script: 'Hi there' }));
    await expect(runStudio(req)).resolves.toEqual({ script: 'Hi there' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.test/v1/studio');
    expect(init.headers).toMatchObject({ 'x-app-user-id': 'user1', 'x-integrity-platform': 'android', 'content-type': 'application/json' });
    expect(init.body).toBe(JSON.stringify(req));
  });
});

describe('runStudio before the request', () => {
  it('is not configured without a proxy URL or with the Studio flag off, and calls nothing', async () => {
    mockConfig.aiBaseUrl = '';
    expect(aiAvailable()).toBe(false);
    expect(await code(runStudio(req))).toBe('not_configured');
    mockConfig.aiBaseUrl = 'https://ai.test';
    mockConfig.aiStudio = false;
    expect(await code(runStudio(req))).toBe('not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not configured while purchases have no user id', async () => {
    mockUser.id = null;
    expect(await code(runStudio(req))).toBe('not_configured');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid request locally', async () => {
    expect(await code(runStudio({ tool: 'generate', topic: '', durationSec: 30 } as StudioRequest))).toBe('invalid_request');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('runStudio network failures', () => {
  it('reports a failed fetch as offline', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    expect(await code(runStudio(req))).toBe('offline');
  });

  it('gives up after 45 s as a timeout (not as a user cancel)', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
    fetchMock.mockImplementation(
      (_u: string, init: { signal: AbortSignal }) =>
        new Promise((_r, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    );
    const ac = new AbortController();
    const p = code(runStudio(req, ac.signal));
    while (fetchMock.mock.calls.length === 0) await new Promise((r) => setImmediate(r));
    jest.advanceTimersByTime(44_999);
    await new Promise((r) => setImmediate(r));
    jest.advanceTimersByTime(1);
    expect(await p).toBe('timeout');
  });
});

describe('integrity transport', () => {
  async function transportFromRun(): Promise<IntegrityTransport> {
    let transport!: IntegrityTransport;
    mockIntegrity.headersFor.mockImplementation(async (_body: string, t: IntegrityTransport) => {
      transport = t;
      return {};
    });
    fetchMock.mockResolvedValue(reply(200, { script: 'x' }));
    await runStudio(req);
    fetchMock.mockReset();
    return transport;
  }

  it('fetches a challenge string, or null for anything else', async () => {
    const t = await transportFromRun();
    fetchMock.mockResolvedValueOnce(reply(200, { challenge: 'abc' }));
    expect(await t.challenge()).toBe('abc');
    expect(fetchMock.mock.calls[0][0]).toBe('https://ai.test/v1/integrity/challenge');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'x-app-user-id': 'user1' });
    fetchMock.mockResolvedValueOnce(reply(200, { challenge: 42 }));
    expect(await t.challenge()).toBeNull();
    fetchMock.mockResolvedValueOnce(reply(503, { error: 'down' }));
    expect(await t.challenge()).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await t.challenge()).toBeNull();
    fetchMock.mockResolvedValueOnce(badJson(200));
    expect(await t.challenge()).toBeNull();
  });

  it('posts the attestation and reports whether the server accepted it', async () => {
    const t = await transportFromRun();
    fetchMock.mockResolvedValueOnce(reply(200, {}));
    expect(await t.attest('key1', 'att', 'chal')).toBe(true);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ keyId: 'key1', attestation: 'att', challenge: 'chal' });
    fetchMock.mockResolvedValueOnce(reply(401, {}));
    expect(await t.attest('key1', 'att', 'chal')).toBe(false);
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await t.attest('key1', 'att', 'chal')).toBe(false);
  });
});

describe('fetchAiBalance failures', () => {
  it('returns null when AI is off, without a user, on an error reply or offline', async () => {
    mockConfig.aiBaseUrl = '';
    expect(await fetchAiBalance()).toBeNull();
    mockConfig.aiBaseUrl = 'https://ai.test';
    mockUser.id = null;
    expect(await fetchAiBalance()).toBeNull();
    mockUser.id = 'user1';
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    expect(await fetchAiBalance()).toBeNull();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await fetchAiBalance()).toBeNull();
  });

  it('does not sign a 403 that is not about integrity', async () => {
    fetchMock.mockResolvedValueOnce(reply(403, { error: 'forbidden' }));
    expect(await fetchAiBalance()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockIntegrity.headersFor).not.toHaveBeenCalled();
  });
});
