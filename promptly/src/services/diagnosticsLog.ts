/**
 * Tiny ring buffer of recent failures for the diagnostics screen and its
 * copyable report. Codes and short error messages only: never script text,
 * transcripts, file contents or personal data. File paths in messages are
 * replaced with <path>. Kept in memory and mirrored to KV so a failure from a
 * previous launch (crash, force quit) is still visible. Nothing here is sent
 * anywhere: the user copies a report and decides whether to share it.
 */
import { setStorageIssueReporter } from '../storage/repositories';
import { getRepositories } from './db';

/** `render`: a screen threw while rendering. `js`: an uncaught JS error. `purchase`: store failures. */
export type DiagnosticsSource = 'recording' | 'speech' | 'transcription' | 'export' | 'mux' | 'storage' | 'render' | 'js' | 'purchase';

export interface DiagnosticsEntry {
  /** Epoch ms. */
  at: number;
  source: DiagnosticsSource;
  code: string;
  message?: string;
}

export interface DiagnosticsStorage {
  load(): Promise<unknown>;
  save(entries: DiagnosticsEntry[]): Promise<void>;
}

export const DIAGNOSTICS_LOG_KEY = 'diagnostics.log.v1';
export const DIAGNOSTICS_LOG_MAX = 30;
const MAX_MESSAGE = 160;
const MAX_CODE = 60;
const SOURCES: ReadonlySet<string> = new Set<DiagnosticsSource>(['recording', 'speech', 'transcription', 'export', 'mux', 'storage', 'render', 'js', 'purchase']);

/** Strip paths/URIs (they can carry file names) and cap the length. */
export function sanitizeMessage(raw: string): string {
  const clean = raw
    // Quoted text ("take_1.mp4", “Holiday with Dana.mp4”, «a script line»): file names are personal, and
    // engines quote the values they choke on, which can be script or caption text.
    .replace(/“[^”]*”|„[^“”]*[“”]|«[^»]*»|"[^"]*"|‘[^’]*’|`[^`]*`|'[^'\s][^']*'/g, '<name>')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\S+/gi, '<path>')
    // Any token with a slash (absolute, relative, bracketed or after "key=" / ":").
    .replace(/[^\s]*\/[^\s]*/g, '<path>')
    // A bare file name left over (path segments with spaces, "take_9f.mp4").
    .replace(/[^\s<>]+\.(mp4|mov|m4v|wav|caf|m4a|aac|json|srt|txt|db|sqlite)\b/gi, '<file>')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > MAX_MESSAGE ? `${clean.slice(0, MAX_MESSAGE - 1)}…` : clean;
}

function messageOf(error: unknown): string | undefined {
  if (error == null) return undefined;
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
  if (!raw) return undefined;
  const msg = sanitizeMessage(raw);
  if (!msg) return undefined;
  // The error type ("TypeError") tells a crash apart from an ordinary failure; plain Error adds nothing.
  const type = error instanceof Error && error.name && error.name !== 'Error' ? sanitizeMessage(error.name).slice(0, 40) : '';
  return type ? sanitizeMessage(`${type}: ${msg}`) : msg;
}

function isEntry(v: unknown): v is DiagnosticsEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return typeof e.at === 'number' && typeof e.code === 'string' && typeof e.source === 'string' && SOURCES.has(e.source);
}

export function createDiagnosticsLog(storage: DiagnosticsStorage, opts: { now?: () => number; max?: number } = {}) {
  const now = opts.now ?? Date.now;
  const max = opts.max ?? DIAGNOSTICS_LOG_MAX;
  let entries: DiagnosticsEntry[] = [];
  /** Resolves true once the earlier launches' entries are merged in; a failed read is retried later. */
  let loaded: Promise<boolean> | null = null;

  const tryLoad = (): Promise<boolean> => {
    if (!loaded) {
      const attempt = (async () => {
        try {
          const raw = await storage.load();
          // Readable but not a list (corrupt): start empty, and later saves replace it.
          const saved = Array.isArray(raw) ? raw.filter(isEntry) : [];
          entries = [...saved, ...entries].sort((a, b) => a.at - b.at).slice(-max);
          return true;
        } catch {
          return false;
        }
      })();
      loaded = attempt;
      // An unreadable log (e.g. storage failing to open this once) is read again on the next call,
      // instead of counting as empty and being overwritten by this launch's entries.
      void attempt.then((ok) => {
        if (!ok && loaded === attempt) loaded = null;
      });
    }
    return loaded;
  };
  const load = (): Promise<void> => tryLoad().then(() => undefined);

  // Saved only after the earlier launches' entries were merged in, so they are never overwritten.
  // Until then this launch's entries wait in memory; the next record() tries again.
  const persist = () => {
    void tryLoad()
      .then((ok) => (ok ? storage.save(entries.slice()) : undefined))
      .catch(() => {
        // Diagnostics must never break the feature that failed.
      });
  };

  return {
    /** Record a failure. Never throws. */
    record(source: DiagnosticsSource, code: string, error?: unknown): void {
      try {
        const message = messageOf(error);
        const entry: DiagnosticsEntry = { at: now(), source, code: sanitizeMessage(String(code)).slice(0, MAX_CODE) || 'unknown' };
        if (message && message !== entry.code) entry.message = message;
        entries = [...entries, entry].slice(-max);
        persist();
      } catch {
        // Never throw into the caller.
      }
    },

    /** Merge entries saved by earlier launches (older) with this launch's. Idempotent. */
    load,

    /** Oldest first. */
    entries(): DiagnosticsEntry[] {
      return entries.slice();
    },

    async clear(): Promise<void> {
      await load();
      entries = [];
      await storage.save([]).catch(() => {});
    },
  };
}

export type DiagnosticsLog = ReturnType<typeof createDiagnosticsLog>;

export const diagnosticsLog = createDiagnosticsLog({
  load: async () => (await getRepositories()).kv.get<unknown>(DIAGNOSTICS_LOG_KEY, []),
  save: async (entries) => (await getRepositories()).kv.set(DIAGNOSTICS_LOG_KEY, entries),
});

/** Shorthand used at failure sites. Never throws. */
export function logDiagnostic(source: DiagnosticsSource, code: string, error?: unknown): void {
  diagnosticsLog.record(source, code, error);
}

/** The part of React Native's global ErrorUtils used here (injected for tests). */
export interface ErrorUtilsLike {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

const INSTALLED = Symbol.for('promptly.diagnostics.globalHandler');

/**
 * Records uncaught JS errors (fatal or not) in the local log, then hands them to the handler that
 * was there before (React Native's red box in development, the crash in release). Idempotent.
 * Returns a function that puts the previous handler back. The KV write is asynchronous, so a fatal
 * error in a release build may close the app before its entry is saved: non-fatal errors are kept
 * reliably, a fatal one only if the write wins the race (not verified on a device).
 */
export function installGlobalErrorHandler(
  record: (source: DiagnosticsSource, code: string, error?: unknown) => void = logDiagnostic,
  utils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils,
): () => void {
  if (!utils || typeof utils.getGlobalHandler !== 'function' || typeof utils.setGlobalHandler !== 'function') return () => {};
  const previous = utils.getGlobalHandler();
  if ((previous as unknown as Record<symbol, boolean> | undefined)?.[INSTALLED]) return () => {};
  const handler = (error: unknown, isFatal?: boolean) => {
    try {
      record('js', isFatal ? 'js_fatal' : 'js_error', error);
    } catch {
      // Logging must never hide the original error.
    }
    previous?.(error, isFatal);
  };
  (handler as unknown as Record<symbol, boolean>)[INSTALLED] = true;
  utils.setGlobalHandler(handler);
  return () => {
    if (utils.getGlobalHandler() === handler) utils.setGlobalHandler(previous);
  };
}

// Corrupt rows read by the storage layer (e.g. unreadable captions JSON) are logged here. The storage
// layer passes a code only, never the row's content.
setStorageIssueReporter((code) => logDiagnostic('storage', code));
