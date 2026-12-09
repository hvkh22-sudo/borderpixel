import { AnalyticsBatcher, createAnalyticsSink, installAnalyticsTransport, resolveAdapter, type AnalyticsAdapter, type AnalyticsBatch, type TimedEvent } from '../analyticsTransport';

const ev = (i: number): TimedEvent => ({ name: 'script_created', source: 'blank', t: i });
const app = { version: '1.0.0', platform: 'ios' };

function recorder(fail: () => boolean = () => false) {
  const batches: AnalyticsBatch[] = [];
  const adapter: AnalyticsAdapter = {
    name: 'test',
    send: async (b) => {
      if (fail()) throw new Error('offline');
      batches.push(b);
    },
  };
  return { adapter, batches };
}

describe('AnalyticsBatcher', () => {
  it('sends in batches with the session and app info only', async () => {
    const { adapter, batches } = recorder();
    const b = new AnalyticsBatcher({ adapter, session: 's1', app, batchSize: 3 });
    for (let i = 0; i < 3; i++) b.add(ev(i));
    await b.flush();
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual({ session: 's1', app, events: [ev(0), ev(1), ev(2)] });
    expect(Object.keys(batches[0]!).sort()).toEqual(['app', 'events', 'session']);
  });

  it('retries a failed batch once, then drops it', async () => {
    let failing = true;
    const { adapter, batches } = recorder(() => failing);
    const b = new AnalyticsBatcher({ adapter, session: 's', app, batchSize: 10 });
    b.add(ev(1));
    await b.flush(); // fails → kept for one retry
    expect(b.pending).toBe(1);
    await b.flush(); // fails again → dropped
    expect(b.pending).toBe(0);
    expect(b.dropped).toBe(1);
    failing = false;
    b.add(ev(2));
    await b.flush();
    expect(batches.map((x) => x.events.map((e) => e.t))).toEqual([[2]]);
  });

  it('keeps the queue bounded, dropping the oldest', async () => {
    const { adapter, batches } = recorder();
    const b = new AnalyticsBatcher({ adapter, session: 's', app, batchSize: 1000, maxQueue: 5 });
    for (let i = 0; i < 8; i++) b.add(ev(i));
    expect(b.pending).toBe(5);
    expect(b.dropped).toBe(3);
    await b.flush();
    expect(batches[0]!.events.map((e) => e.t)).toEqual([3, 4, 5, 6, 7]);
  });

  it('does not put back a batch that failed after opt-out cleared the queue', async () => {
    let reject: (e: Error) => void = () => {};
    const sent: AnalyticsBatch[] = [];
    let calls = 0;
    const adapter: AnalyticsAdapter = {
      name: 'test',
      send: (batch) => {
        calls++;
        if (calls === 1) return new Promise<void>((_, r) => (reject = r));
        sent.push(batch);
        return Promise.resolve();
      },
    };
    const b = new AnalyticsBatcher({ adapter, session: 's', app, batchSize: 10 });
    b.add(ev(1));
    const inFlight = b.flush();
    b.clear(); // the user turns analytics off while the send is in flight
    reject(new Error('offline'));
    await inFlight;
    expect(b.pending).toBe(0);
    await b.flush();
    expect(sent).toHaveLength(0);
  });
});

describe('resolveAdapter', () => {
  it('is off unless a provider and an https URL are both set', () => {
    expect(resolveAdapter({ provider: undefined, url: undefined })).toBeNull();
    expect(resolveAdapter({ provider: 'none', url: 'https://x.example/e' })).toBeNull();
    expect(resolveAdapter({ provider: 'http-json', url: undefined })).toBeNull();
    expect(resolveAdapter({ provider: 'http-json', url: 'http://x.example/e' })).toBeNull();
    // A named provider has no adapter until one is chosen.
    expect(resolveAdapter({ provider: 'posthog', url: 'https://x.example/e' })).toBeNull();
    expect(resolveAdapter({ provider: 'http-json', url: 'https://x.example/e' })?.name).toBe('http-json');
  });

  it('posts JSON with no credentials and treats HTTP errors as failures', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let status = 200;
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: status < 400, status } as Response;
    }) as unknown as typeof fetch;
    const made = createAnalyticsSink({ provider: 'http-json', url: 'https://x.example/e' }, app, 'sess', fetcher)!;
    made.sink(ev(1));
    await made.batcher.flush();
    expect(calls[0]!.url).toBe('https://x.example/e');
    expect(calls[0]!.init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ session: 'sess', app, events: [ev(1)] });
    status = 500;
    made.sink(ev(2));
    await made.batcher.flush();
    expect(made.batcher.pending).toBe(1);
  });

  it('creates no sink by default', () => {
    expect(createAnalyticsSink({ provider: undefined, url: undefined }, app, 's')).toBeNull();
  });
});

describe('installAnalyticsTransport', () => {
  const base = { app, session: 's', onBackground: () => () => {}, onOptOut: () => () => {} };

  it('does nothing without a configured provider (the shipped default)', () => {
    const setSink = jest.fn();
    installAnalyticsTransport({ ...base, cfg: { provider: undefined, url: undefined }, setSink })();
    expect(setSink).not.toHaveBeenCalled();
  });

  it('flushes when the app goes to the background and forgets unsent events on opt-out', async () => {
    let sink: ((e: TimedEvent) => void) | null = null;
    let background = () => {};
    let optOut = () => {};
    const bodies: string[] = [];
    const fetcher = (async (_u: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return { ok: true, status: 200 } as Response;
    }) as unknown as typeof fetch;
    const stop = installAnalyticsTransport({
      ...base,
      cfg: { provider: 'http-json', url: 'https://x.example/e' },
      fetcher,
      setSink: (s) => (sink = s),
      onBackground: (cb) => ((background = cb), () => {}),
      onOptOut: (cb) => ((optOut = cb), () => {}),
    });
    sink!(ev(1));
    background();
    await new Promise((r) => setTimeout(r, 0));
    expect(bodies).toHaveLength(1);
    sink!(ev(2));
    optOut();
    background();
    await new Promise((r) => setTimeout(r, 0));
    expect(bodies).toHaveLength(1);
    stop();
  });
});
