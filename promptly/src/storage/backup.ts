/**
 * Local script backup: a single, versioned JSON file with scripts, their
 * version history and folders. Recordings are not included (they are large
 * media and stay in the documents directory).
 *
 * Serialize / parse / merge are pure; `collectBackup` and `importBackup` are
 * thin glue over the repositories. Import merges and never overwrites: an
 * existing row is never updated or deleted.
 */
import type { Folder, FolderRepository, Script, ScriptRepository, ScriptVersionRow } from './repositories';
import { folderNameKey, normalizeFolderName, stripNul } from './repositories';

export const BACKUP_FORMAT = 'promptly.scripts-backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  folders: Folder[];
  scripts: Script[];
  versions: ScriptVersionRow[];
}

export interface BackupFile extends BackupData {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
}

export type BackupErrorCode = 'invalid_json' | 'not_a_backup' | 'unsupported_version' | 'malformed' | 'too_large';

export class BackupError extends Error {
  constructor(
    readonly code: BackupErrorCode,
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'BackupError';
  }
}

export function serializeBackup(data: BackupData, exportedAt: number): string {
  const file: BackupFile = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    folders: data.folders.map((f) => ({ id: f.id, name: f.name, createdAt: f.createdAt, sortOrder: f.sortOrder })),
    scripts: data.scripts.map((s) => ({
      id: s.id,
      title: s.title,
      body: s.body,
      favorite: s.favorite,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      lastOpenedAt: s.lastOpenedAt,
      folderId: s.folderId,
    })),
    versions: data.versions.map((v) => ({ id: v.id, scriptId: v.scriptId, body: v.body, source: v.source, createdAt: v.createdAt })),
  };
  return JSON.stringify(file, null, 2);
}

// ----- Parsing (strict structure, tolerant of dangling references) -----

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 128;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
// A future time (the device clock was set ahead) is clamped to now rather than rejecting the whole
// file: left as is it would sort first forever or show "Invalid Date".
const clampTime = (t: number, now: number) => Math.min(t, now);

function fail(detail: string): never {
  throw new BackupError('malformed', detail);
}

/**
 * Null for a folder whose name is only invisible characters, or is '': older versions let such a
 * blank folder be created (a name of only U+0000 was stored as '' on iOS, which binds text as a C
 * string), and its backup must still restore. The folder is dropped and its scripts come back
 * unfiled (the dangling-reference rule in parseBackup). A name of only whitespace was never
 * creatable, so it still marks the file as malformed.
 */
function parseFolder(v: unknown, i: number, now: number): Folder | null {
  if (!isObj(v) || !isId(v.id) || typeof v.name !== 'string' || !isTime(v.createdAt) || typeof v.sortOrder !== 'number' || !Number.isFinite(v.sortOrder)) {
    fail(`folders[${i}]`);
  }
  const name = normalizeFolderName(v.name);
  if (!name) {
    if (v.name === '' || v.name.replace(/\s+/g, '') !== '') return null;
    fail(`folders[${i}].name`);
  }
  return { id: v.id, name, createdAt: clampTime(v.createdAt, now), sortOrder: v.sortOrder };
}

function parseScript(v: unknown, i: number, now: number): Script {
  if (
    !isObj(v) ||
    !isId(v.id) ||
    typeof v.title !== 'string' ||
    typeof v.body !== 'string' ||
    typeof v.favorite !== 'boolean' ||
    !isTime(v.createdAt) ||
    !isTime(v.updatedAt) ||
    !(v.lastOpenedAt === null || isTime(v.lastOpenedAt)) ||
    !(v.folderId === null || isId(v.folderId))
  ) {
    fail(`scripts[${i}]`);
  }
  // U+0000 is dropped here, as on create and update: iOS SQLite would cut the stored text at it, and
  // the merge's skip check must compare the text that is actually stored.
  return {
    id: v.id,
    title: stripNul(v.title),
    body: stripNul(v.body),
    favorite: v.favorite,
    createdAt: clampTime(v.createdAt, now),
    updatedAt: clampTime(v.updatedAt, now),
    lastOpenedAt: v.lastOpenedAt === null ? null : clampTime(v.lastOpenedAt, now),
    folderId: v.folderId,
  };
}

function parseVersion(v: unknown, i: number, now: number): ScriptVersionRow {
  if (!isObj(v) || !isId(v.id) || !isId(v.scriptId) || typeof v.body !== 'string' || typeof v.source !== 'string' || !isTime(v.createdAt)) {
    fail(`versions[${i}]`);
  }
  return { id: v.id, scriptId: v.scriptId, body: stripNul(v.body), source: v.source, createdAt: clampTime(v.createdAt, now) };
}

function assertUniqueIds(rows: { id: string }[], what: string): void {
  const seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.id)) fail(`duplicate ${what} id`);
    seen.add(r.id);
  }
}

/**
 * Validates a backup file (a leading byte order mark is ignored). Throws `BackupError` for anything that is not a
 * well-formed backup of a supported version. A script pointing at a folder
 * missing from the file lands in "No folder"; versions of scripts missing from
 * the file are dropped (they cannot be shown without their script).
 */
export function parseBackup(text: string): BackupData {
  let raw: unknown;
  try {
    // A file re-saved as "UTF-8 with BOM" (Windows Notepad, PowerShell) keeps the BOM in Android's text read.
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new BackupError('invalid_json');
  }
  if (!isObj(raw) || raw.format !== BACKUP_FORMAT) throw new BackupError('not_a_backup');
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version) || raw.version < 1 || raw.version > BACKUP_VERSION) {
    throw new BackupError('unsupported_version', String(raw.version));
  }
  if (!Array.isArray(raw.folders) || !Array.isArray(raw.scripts) || !Array.isArray(raw.versions)) fail('missing arrays');

  const now = Date.now();
  const folders = raw.folders.map((v, i) => parseFolder(v, i, now)).filter((f): f is Folder => f !== null);
  const scripts = raw.scripts.map((v, i) => parseScript(v, i, now));
  const versions = raw.versions.map((v, i) => parseVersion(v, i, now));
  assertUniqueIds(folders, 'folder');
  assertUniqueIds(scripts, 'script');
  assertUniqueIds(versions, 'version');

  const folderIds = new Set(folders.map((f) => f.id));
  const scriptIds = new Set(scripts.map((s) => s.id));
  return {
    folders,
    scripts: scripts.map((s) => (s.folderId && !folderIds.has(s.folderId) ? { ...s, folderId: null } : s)),
    versions: versions.filter((v) => scriptIds.has(v.scriptId)),
  };
}

// ----- Merge planning -----

export interface ExistingState {
  folders: Folder[];
  /** Every stored script id (including soft-deleted) with the fields used to detect an identical copy. */
  scripts: Map<string, Pick<Script, 'title' | 'body' | 'updatedAt'> & { deleted?: boolean }>;
  versionIds: Set<string>;
}

export interface MergePlan extends BackupData {
  /** Scripts whose stored copy is soft-deleted: restored in place (same id) with the backup's content. */
  restoredScripts: Script[];
  /** Scripts already present (same id and text, or the same text under another id) — not imported twice. */
  skippedScripts: number;
}

/** Same rule as creating a folder: case-insensitive and independent of the device locale. */
const folderKey = folderNameKey;
/**
 * Ids are put into routes unencoded (`/scripts/${id}`), so an id with '/', '?', '#' or '%' could
 * never be opened. The app writes UUIDs (hex and hyphens), which always pass.
 */
const ROUTE_SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Plans an import that only adds rows. Rules:
 * - A folder whose name matches an existing folder (case-insensitive) is merged into it.
 * - A script with the same id and text as a stored one, or the same text (title and body) as any
 *   stored script, is skipped. Within the file, a repeat with the same text and edit time is skipped.
 * - A script whose stored copy is soft-deleted is restored in place with the backup's content.
 * - Any other id that collides, or is not route-safe (a hand-edited file), gets a fresh id;
 *   references are rewritten.
 */
export function planMerge(existing: ExistingState, incoming: BackupData, newId: () => string): MergePlan {
  const taken = new Set<string>([...existing.folders.map((f) => f.id), ...existing.scripts.keys(), ...existing.versionIds]);
  const freshId = (id: string) => {
    if (!taken.has(id) && ROUTE_SAFE_ID.test(id)) {
      taken.add(id);
      return id;
    }
    let next = newId();
    while (taken.has(next)) next = newId();
    taken.add(next);
    return next;
  };

  const byName = new Map(existing.folders.map((f) => [folderKey(f.name), f.id]));
  let nextOrder = existing.folders.reduce((m, f) => Math.max(m, f.sortOrder), -1) + 1;
  const folderMap = new Map<string, string>();
  const folders: Folder[] = [];
  for (const f of [...incoming.folders].sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt)) {
    const match = byName.get(folderKey(f.name));
    if (match) {
      folderMap.set(f.id, match);
      continue;
    }
    const id = freshId(f.id);
    folderMap.set(f.id, id);
    byName.set(folderKey(f.name), id);
    folders.push({ ...f, id, sortOrder: nextOrder++ });
  }

  const scriptMap = new Map<string, string>();
  const skipped = new Set<string>();
  const scripts: Script[] = [];
  const restoredScripts: Script[] = [];
  const restored = new Set<string>();
  // The same text under another id in the library is a copy a previous import already added: skip
  // it, so importing one backup twice never duplicates scripts. Matched on title and body only:
  // updatedAt cannot be compared with stored rows, because a future time is clamped to the
  // parse-time now (parseScript), so the copy stored by the first import has a different time than
  // the same row parsed again.
  const textKey = (s: Pick<Script, 'title' | 'body'>) => `${s.title}\u0000${s.body}`;
  const inLibrary = new Set([...existing.scripts.values()].filter((s) => !s.deleted).map(textKey));
  // Within one file every time was clamped against the same now, so the edit time still tells two
  // scripts with the same text apart: a library with intentional identical copies restores whole.
  const contentKey = (s: Pick<Script, 'title' | 'body' | 'updatedAt'>) => `${s.updatedAt}\u0000${textKey(s)}`;
  const inFile = new Set<string>();
  for (const s of incoming.scripts) {
    const stored = existing.scripts.get(s.id);
    if (stored?.deleted) {
      // Deleted on this device since the backup: bring it back rather than treating it as present.
      restored.add(s.id);
      scriptMap.set(s.id, s.id);
      restoredScripts.push({ ...s, folderId: s.folderId ? (folderMap.get(s.folderId) ?? null) : null });
      continue;
    }
    // Same id and same text is the same script, whatever updatedAt says: a future time is clamped on
    // import (parseScript), so a device that still stores it would otherwise add a copy every time.
    if (stored && stored.title === s.title && stored.body === s.body) {
      skipped.add(s.id);
      scriptMap.set(s.id, s.id);
      continue;
    }
    if (inLibrary.has(textKey(s)) || inFile.has(contentKey(s))) {
      skipped.add(s.id);
      continue;
    }
    inFile.add(contentKey(s));
    const id = freshId(s.id);
    scriptMap.set(s.id, id);
    scripts.push({ ...s, id, folderId: s.folderId ? (folderMap.get(s.folderId) ?? null) : null });
  }

  const versions: ScriptVersionRow[] = [];
  for (const v of incoming.versions) {
    const scriptId = scriptMap.get(v.scriptId);
    if (!scriptId) continue;
    // Versions of a skipped (already present) or restored script: add only the ones not stored yet.
    if ((skipped.has(v.scriptId) || restored.has(v.scriptId)) && existing.versionIds.has(v.id)) continue;
    versions.push({ ...v, id: freshId(v.id), scriptId });
  }

  return { folders, scripts, restoredScripts, versions, skippedScripts: skipped.size };
}

// ----- Repository glue -----

export interface BackupRepos {
  scripts: ScriptRepository;
  folders: FolderRepository;
  /**
   * Runs `fn` in one database transaction, with repositories bound to it: all of it is stored or
   * none of it. Without it (tests over a bare executor) the writes run one by one.
   */
  transaction?<T>(fn: (repos: Pick<BackupRepos, 'scripts' | 'folders'>) => Promise<T>): Promise<T>;
}

export async function collectBackup(repos: BackupRepos): Promise<BackupData> {
  const [{ scripts, versions }, folders] = await Promise.all([repos.scripts.exportAll(), repos.folders.list()]);
  return { folders, scripts, versions };
}

export interface ImportResult {
  scriptsAdded: number;
  foldersAdded: number;
  versionsAdded: number;
  skippedScripts: number;
}

/** Parses and merges a backup file into storage. Throws `BackupError` before writing anything if the file is invalid. */
export async function importBackup(repos: BackupRepos, text: string, newId: () => string): Promise<ImportResult> {
  const incoming = parseBackup(text);
  const [folders, ids] = await Promise.all([repos.folders.list(), repos.scripts.existingIds()]);
  const plan = planMerge({ folders, scripts: ids.scripts, versionIds: ids.versions }, incoming, newId);
  // One transaction: a failure part way (disk full, a constraint) leaves storage as it was. Half an
  // import would make a retry skip scripts whose versions were never written, or restore twice.
  let versionsAdded = 0;
  const write = async (r: Pick<BackupRepos, 'scripts' | 'folders'>) => {
    for (const f of plan.folders) await r.folders.insert(f);
    for (const s of plan.scripts) await r.scripts.insertImported(s);
    for (const s of plan.restoredScripts) {
      // The stored (deleted) copy may be newer than the backup: keep it as a version, never overwrite it.
      const stored = ids.scripts.get(s.id);
      if (stored && stored.body !== s.body) await r.scripts.addVersion(s.id, stored.body, 'before_restore');
      await r.scripts.restoreImported(s);
    }
    for (const v of plan.versions) await r.scripts.insertImportedVersion(v);
    // Inserted as they are, so a script restored with a long history is brought back under the cap.
    await r.scripts.capImportedVersions(plan.versions.map((v) => v.scriptId));
    // Report what was kept: the cap may have just dropped some of the imported versions.
    const kept = (await r.scripts.existingIds()).versions;
    versionsAdded = plan.versions.filter((v) => kept.has(v.id)).length;
  };
  if (repos.transaction) await repos.transaction(write);
  else await write(repos);
  return {
    scriptsAdded: plan.scripts.length + plan.restoredScripts.length,
    foldersAdded: plan.folders.length,
    versionsAdded,
    skippedScripts: plan.skippedScripts,
  };
}

/** File name for an export, e.g. `camfident-scripts-2026-10-20.json` (local date). */
export function backupFileName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `camfident-scripts-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}.json`;
}
