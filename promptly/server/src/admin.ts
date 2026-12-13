/**
 * Operator route for data deletion requests (privacy policy: "email support with the anonymous
 * purchase ID shown in Settings › Privacy & data; we delete what the server holds for it within 30 days").
 *
 *   POST /admin/delete-user   Authorization: Bearer <ADMIN_TOKEN>   {"userId": "<app user id>"}
 *
 * - Exists only while ADMIN_TOKEN is set to at least 32 characters; otherwise every request continues
 *   to the public API exactly like an unknown path (handleAdmin returns null).
 * - Runs before the AI kill switch, rate limits, quota and device integrity: it touches no IP or global
 *   counter and needs no integrity token. No CORS headers, so a browser page can never call it
 *   (the Authorization header forces a preflight, which gets no grant).
 * - Erases the user's Durable Object (quota counters, entitlement cache, App Attest key records and
 *   counters, challenges, the ownership index) and the shared App Attest ownership records naming
 *   the user. IP day counters and global spend totals hold no user id and are not touched.
 * - Answers 200 {"erased": true} whether or not anything was stored, and logs no user id.
 *
 * Operator steps: docs/launch/data-deletion-runbook.md.
 */
import { sha256, equalBytes } from './bytes';
import { json, readJson } from './handler';
import { appAttestKeyIds, forgetAppAttestOwnership, reindexAppAttestKeys } from './integrity';
import type { QuotaStore } from './quota';
import { isValidAppUserId } from './validate';

export const ADMIN_DELETE_PATH = '/admin/delete-user';
/** A shorter token (or none) disables the route: guessing must stay out of reach without rate limits. */
export const MIN_ADMIN_TOKEN_LENGTH = 32;

export interface AdminDeps {
  store: QuotaStore;
  adminToken?: string;
  log: (entry: Record<string, string | number>) => void;
}

export const adminEnabled = (token: string | undefined): token is string => typeof token === 'string' && token.length >= MIN_ADMIN_TOKEN_LENGTH;

/** Constant-time: both sides are hashed first, so neither content nor length leaks through timing. */
async function tokenMatches(header: string | null, expected: string): Promise<boolean> {
  const presented = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
  const [a, b] = await Promise.all([sha256(presented), sha256(expected)]);
  return equalBytes(a, b);
}

/**
 * Deletes everything the server holds for `userId`. The user's scope is erased first, atomically, and
 * reports which key ids it held, so a key registration racing the request cannot slip between a read
 * and the erase; the shared ownership records are then deleted by those ids. If that step fails twice,
 * the index entries are written back before the error propagates, so the repeated request finds them.
 */
export async function eraseUser(store: QuotaStore, userId: string, now = Date.now()): Promise<{ sharedRecords: number }> {
  const keyIds = appAttestKeyIds(await store.eraseScope(`user:${userId}`));
  try {
    return { sharedRecords: await forgetAppAttestOwnership(store, userId, keyIds) };
  } catch {
    try {
      return { sharedRecords: await forgetAppAttestOwnership(store, userId, keyIds) };
    } catch (e) {
      await reindexAppAttestKeys(store, userId, keyIds, now);
      throw e;
    }
  }
}

/** Handles the admin route, or returns null when the request is not for it (or it is disabled). */
export async function handleAdmin(req: Request, deps: AdminDeps): Promise<Response | null> {
  if (!adminEnabled(deps.adminToken)) return null;
  if (req.method !== 'POST' || new URL(req.url).pathname !== ADMIN_DELETE_PATH) return null;

  if (!(await tokenMatches(req.headers.get('authorization'), deps.adminToken))) {
    deps.log({ event: 'admin_unauthorized' });
    return json(401, { error: 'unauthorized' });
  }
  const read = await readJson(req);
  if ('error' in read) return read.error;
  const userId = (read.body as { userId?: unknown } | null)?.userId;
  if (!isValidAppUserId(userId)) return json(400, { error: 'invalid_user_id' });

  try {
    const { sharedRecords } = await eraseUser(deps.store, userId);
    deps.log({ event: 'admin_user_erased', sharedRecords });
    return json(200, { erased: true });
  } catch {
    // Safe to retry: erasure is idempotent, and eraseUser writes the key index back when it fails
    // after the scope erase, so the repeated request still finds the shared records.
    deps.log({ event: 'admin_erase_failed' });
    return json(503, { error: 'erase_failed' });
  }
}
