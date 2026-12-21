/**
 * Provider-neutral analytics transport: batches allow-listed events (analytics.ts) and hands
 * each batch to an adapter. **No provider is wired**: `createAnalyticsSink` returns null unless
 * both EXPO_PUBLIC_ANALYTICS_PROVIDER and EXPO_PUBLIC_ANALYTICS_URL are set, and choosing a
 * provider needs founder approval (privacy labels, possible spend). See
 * docs/business/analytics-providers-2026-12-08.md.
 *
 * Guarantees, whatever the adapter:
 * - only the event fields defined in analytics.ts are sent, plus a per-launch random session id
 *   (no device id, no advertising id, no user id);
 * - the queue is bounded (oldest dropped first) and lives in memory only;
 * - a failed batch is retried once on the next flush, then dropped;
 * - a send that takes longer than SEND_TIMEOUT_MS counts as failed, so one hung request cannot
 *   block every later flush;
 * - clear() (opt-out) also discards a batch whose send was in flight and then failed;
 * - nothing throws into the app.
 */
import type { AnalyticsEvent } from './analytics';

export type TimedEvent = AnalyticsEvent & { t: number };

export interface AnalyticsBatch {
  /** Random per launch; links events of one session, nothing across launches. */
  session: string;
  app: { version: string; platform: string };
  events: TimedEvent[];
}

export interface AnalyticsAdapter {
  readonly name: string;
  send(batch: AnalyticsBatch): Promise<void>;
}

export const MAX_QUEUE = 200;
export const BATCH_SIZE = 20;
export const FLUSH_MS = 30_000;
/** Longest a single send may take before it counts as failed (RN's Android fetch has no timeout). */
export const SEND_TIMEOUT_MS = 15_000;

export interface BatcherOptions {
  adapter: AnalyticsAdapter;
  session: string;
  app: AnalyticsBatch['app'];
  batchSize?: number;
  maxQueue?: number;
}

export class AnalyticsBatcher {
  private queue: TimedEvent[] = [];
  private retry: TimedEvent[] | null = null;
  private sending = false;
  /** Bumped by clear(): a send that was in flight then must not put its events back. */
  private generation = 0;
  dropped = 0;

  constructor(private readonly opts: BatcherOptions) {}

  /** Opt-out: forget everything not yet sent. */
  clear(): void {
    this.generation++;
    this.queue = [];
    this.retry = null;
  }

  get pending(): number {
    return this.queue.length + (this.retry?.length ?? 0);
  }

  add(e: TimedEvent): void {
    this.queue.push(e);
    const max = this.opts.maxQueue ?? MAX_QUEUE;
    if (this.queue.length > max) {
      this.dropped += this.queue.length - max;
      this.queue.splice(0, this.queue.length - max);
    }
    if (this.queue.length >= (this.opts.batchSize ?? BATCH_SIZE)) void this.flush();
  }

  /** Sends the retry batch (if any) then up to one batch of queued events. */
  async flush(): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    try {
      if (this.retry) {
        const again = this.retry;
        this.retry = null;
        // Second failure: drop it (no unbounded retries, no persistence).
        if (!(await this.trySend(again))) this.dropped += again.length;
      }
      if (this.queue.length === 0) return;
      const batch = this.queue.splice(0, this.opts.batchSize ?? BATCH_SIZE);
      const gen = this.generation;
      if (!(await this.trySend(batch)) && gen === this.generation) this.retry = batch;
    } finally {
      this.sending = false;
    }
  }

  private async trySend(events: TimedEvent[]): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.opts.adapter.send({ session: this.opts.session, app: this.opts.app, events }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('analytics send timed out')), SEND_TIMEOUT_MS);
        }),
      ]);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** POSTs each batch as JSON to one endpoint. No headers beyond Content-Type: no keys in the bundle. */
export function httpJsonAdapter(url: string, fetcher: typeof fetch = fetch): AnalyticsAdapter {
  return {
    name: 'http-json',
    async send(batch) {
      // Abort at the batcher's limit too, so a hung request releases its socket.
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
      try {
        const res = await fetcher(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(batch),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`analytics ${res.status}`);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export interface TransportConfig {
  provider: string | undefined;
  url: string | undefined;
}

/** Null (events stay local) unless a provider and an https endpoint are both configured. */
export function resolveAdapter(cfg: TransportConfig, fetcher?: typeof fetch): AnalyticsAdapter | null {
  const provider = cfg.provider?.trim().toLowerCase();
  if (!provider || provider === 'none') return null;
  if (!cfg.url || !/^https:\/\//.test(cfg.url)) return null;
  if (provider === 'http-json') return httpJsonAdapter(cfg.url, fetcher);
  // Named providers get their own adapter only after the founder picks one.
  return null;
}

/** A sink for analytics.ts, or null when no provider is configured (the default). */
export function createAnalyticsSink(
  cfg: TransportConfig,
  app: AnalyticsBatch['app'],
  session: string,
  fetcher?: typeof fetch,
): { sink: (e: TimedEvent) => void; batcher: AnalyticsBatcher } | null {
  const adapter = resolveAdapter(cfg, fetcher);
  if (!adapter) return null;
  const batcher = new AnalyticsBatcher({ adapter, session, app });
  return { sink: (e) => batcher.add(e), batcher };
}

/**
 * Start-up wiring. With no provider configured (the default) this does nothing and returns a
 * no-op. Otherwise: events go to the batcher, it flushes every FLUSH_MS and when the app leaves
 * the foreground, and turning analytics off forgets anything unsent.
 */
export function installAnalyticsTransport(deps: {
  cfg: TransportConfig;
  app: AnalyticsBatch['app'];
  session: string;
  setSink(sink: (e: TimedEvent) => void): void;
  onBackground(cb: () => void): () => void;
  onOptOut(cb: () => void): () => void;
  fetcher?: typeof fetch;
}): () => void {
  const made = createAnalyticsSink(deps.cfg, deps.app, deps.session, deps.fetcher);
  if (!made) return () => {};
  deps.setSink(made.sink);
  const timer = setInterval(() => void made.batcher.flush(), FLUSH_MS);
  const offBg = deps.onBackground(() => void made.batcher.flush());
  const offOpt = deps.onOptOut(() => made.batcher.clear());
  return () => {
    clearInterval(timer);
    offBg();
    offOpt();
  };
}
