import { sanitizeCue, type Cue } from '../features/captions/captions';
import { isCaptionStyleId, type CaptionPosition, type CaptionStyleId } from '../features/captions/captionStyles';
import { boundedMemo } from '../features/scripts/boundedMemo';
import { hasMarks, markSpans } from '../features/teleprompter/marks';
import { boundaryAtOrBefore } from '../utils/graphemes';
import type { SqlExecutor, SqlValue } from './sql';

export interface Script {
  id: string;
  title: string;
  body: string;
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
  /** `null` means the script is in "No folder". */
  folderId: string | null;
}

export interface ScriptVersionRow {
  id: string;
  scriptId: string;
  body: string;
  source: string;
  createdAt: number;
}

export type ScriptSort = 'updated' | 'recent' | 'title';

interface ScriptRow {
  id: string;
  title: string;
  body: string;
  favorite: number;
  created_at: number;
  updated_at: number;
  last_opened_at: number | null;
  folder_id: string | null;
}

const toScript = (r: ScriptRow): Script => ({
  id: r.id,
  title: r.title,
  body: r.body,
  favorite: r.favorite === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  lastOpenedAt: r.last_opened_at,
  folderId: r.folder_id ?? null,
});

export interface Deps {
  db: SqlExecutor;
  newId: () => string;
  now: () => number;
}

/**
 * First `max` UTF-16 code units of `s`, never ending in half of a surrogate pair. A lone high
 * surrogate (an emoji cut in two) is turned into U+FFFD on its way into SQLite, so the stored text
 * would no longer equal the text kept in memory.
 */
export function sliceUnits(s: string, max: number): string {
  const cut = s.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/**
 * At most the first `max` UTF-16 code units of `s`, cut at the last grapheme boundary: a flag, a ZWJ
 * emoji sequence or a skin-tone modifier is kept whole or left out, never split into another emoji.
 * A single grapheme longer than `max` falls back to sliceUnits (surrogate-safe).
 */
function sliceGraphemes(s: string, max: number): string {
  if (s.length <= max) return s;
  // Only the head matters (the cut and the code point after it): runs on every keystroke, so a long
  // first line is not split into code points whole.
  const cps = Array.from(s.slice(0, max + 16));
  let i = 0;
  let units = 0;
  while (units + cps[i]!.length <= max) units += cps[i++]!.length;
  const cut = boundaryAtOrBefore(cps, i);
  return cut > 0 ? cps.slice(0, cut).join('') : sliceUnits(s, max);
}

/** Derive a title from the first line when the user has not named the script. */
export function deriveTitle(body: string, fallback: string): string {
  // Called on every keystroke: read line by line up to the first non-blank one instead of splitting
  // the whole body (same result as body.split('\n').find((l) => l.trim().length > 0)?.trim()).
  let first = '';
  for (let start = 0; start <= body.length; ) {
    const nl = body.indexOf('\n', start);
    const end = nl === -1 ? body.length : nl;
    const line = body.slice(start, end).trim();
    if (line) {
      first = line;
      break;
    }
    if (nl === -1) break;
    start = nl + 1;
  }
  if (!first) return fallback;
  return first.length > 48 ? `${sliceGraphemes(first, 47).trimEnd()}…` : first;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Combining marks that are optional diacritics for search: the general combining diacritical blocks (Latin,
 * Greek, Cyrillic accents), Hebrew niqqud and cantillation, and Arabic harakat and Quranic marks. Marks in other
 * scripts (Indic vowel signs and viramas, Thai tone marks, kana voicing marks) change the word and are kept.
 * The lookahead keeps non-mark characters inside these ranges, such as Hebrew maqaf or Arabic end of ayah.
 */
const SEARCH_DIACRITICS =
  /(?=\p{M})[\u0300-\u036F\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F\u0591-\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]/gu;

/**
 * Format characters that never render anything: soft hyphen, zero-width space, word joiner and the BOM.
 * Search and folder names both drop them (a regex character-class body, shared so the two stay in step).
 */
const INVISIBLE_FORMAT_CHARS = '\\u00AD\\u200B\\u2060\\uFEFF';

/**
 * What search drops besides accents: the invisible format characters, Arabic tatweel, zero-width (non-)joiners and
 * variation selectors (these only pick a glyph style, emoji vs text heart, so '❤️' still finds '❤').
 */
const SEARCH_IGNORED_RE = new RegExp(`[${INVISIBLE_FORMAT_CHARS}\\u0640\\u200C\\u200D\\uFE00-\\uFE0F]|[\\u{E0100}-\\u{E01EF}]`, 'gu');

/**
 * Case-, accent- and niqqud-insensitive form for search; Arabic tatweel and invisible format characters are dropped.
 * Apostrophe and double-quote look-alikes (iOS Smart Punctuation, Hebrew geresh/gershayim) fold to ASCII ' and ".
 * The quote fold runs before NFKD, which would otherwise turn U+00B4 into a space plus a combining accent.
 * NFKD folds width and compatibility forms and splits accents off; after the diacritics go, NFC recomposes what
 * remains, so パ (ハ + U+309A after NFKD) stays パ and never matches ハ.
 * Lowercasing ignores the device locale (a Turkish default would turn 'I' into dotless 'ı'), and dotless 'ı'
 * folds to 'i' so either Turkish spelling matches; 'İ' already becomes 'I' through NFKD.
 * German 'ß' folds to 'ss' ('ẞ' lowercases to 'ß'), so 'strasse' finds 'Straße' and 'straße' finds 'STRASSE'.
 * Search only: folder names compare with folderNameKey, which does not use this.
 */
export function foldForSearch(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201B\u02BC\u05F3\u0060\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201F\u05F4]/g, '"')
    .normalize('NFKD')
    .replace(SEARCH_DIACRITICS, '')
    .normalize('NFC')
    .replace(SEARCH_IGNORED_RE, '')
    .toLowerCase()
    .replace(/\u0131/g, 'i')
    .replace(/ß/g, 'ss');
}

/**
 * Search form of a title, body or query: foldForSearch of the text as the prompter reads it. The asterisks of an
 * `*emphasis*` mark are dropped and a `//` pause counts as a space (marks.ts decides what is a mark, so a URL's
 * `//` stays), then every whitespace run (line break, tab, double space) becomes one space. So 'say this now'
 * finds 'Say *this* now' and 'to the' finds 'Welcome to\nthe show'. Stored text is never changed.
 */
function searchKey(text: string): string {
  const read = hasMarks(text)
    ? markSpans(text)
        .map((s) => (s.kind === 'markup' ? '' : s.kind === 'pause' ? ' ' : text.slice(s.start, s.end)))
        .join('')
    : text;
  return foldForSearch(read).replace(/\s+/g, ' ');
}

/** Distinct script bodies whose search fold is kept between queries. */
export const SEARCH_FOLD_CACHE_SIZE = 200;

/** searchKey of a script body, remembered so each query does not refold every unchanged body. */
const foldBodyForSearch = boundedMemo(SEARCH_FOLD_CACHE_SIZE, searchKey);

/** foldForSearch of a script body as stored (marks kept), remembered like foldBodyForSearch. */
const foldRawBodyForSearch = boundedMemo(SEARCH_FOLD_CACHE_SIZE, foldForSearch);

/**
 * Whether a script matches a trimmed, non-empty library search query: in its read form (searchKey), or else
 * literally, marks included. The literal match keeps everything that matched before marks were read: a query
 * made only of marks ('//'), and a half-typed '*this' or 'say *th' while the query's mark is not yet closed.
 */
function matchesQuery(script: Script, query: string, key: string): boolean {
  if (key && (searchKey(script.title).includes(key) || foldBodyForSearch(script.body).includes(key))) return true;
  // Without a mark character in the query, the literal match finds nothing the read form missed.
  if (key && !/[*/]/.test(query)) return false;
  const raw = foldForSearch(query);
  return foldForSearch(script.title).includes(raw) || foldRawBodyForSearch(script.body).includes(raw);
}

/** Version rows kept per script, including the pinned oldest one. */
export const MAX_STORED_VERSIONS = 30;

const TITLE_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Script text without U+0000. expo-sqlite on iOS binds text as a C string (length -1), so a NUL
 * (a paste from another app, a stray byte) would silently cut the stored script at that point.
 */
export function stripNul(text: string): string {
  return text.includes('\u0000') ? text.replace(/\u0000/g, '') : text;
}

export class ScriptRepository {
  constructor(private readonly deps: Deps) {}

  async create(input: { title: string; body: string; folderId?: string | null; favorite?: boolean }): Promise<Script> {
    const now = this.deps.now();
    const script: Script = {
      id: this.deps.newId(),
      title: stripNul(input.title),
      body: stripNul(input.body),
      favorite: input.favorite ?? false,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: now,
      folderId: input.folderId ?? null,
    };
    await this.deps.db.runAsync(
      'INSERT INTO scripts (id, title, body, favorite, created_at, updated_at, last_opened_at, folder_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [script.id, script.title, script.body, script.favorite ? 1 : 0, now, now, now, script.folderId],
    );
    return script;
  }

  async get(id: string): Promise<Script | null> {
    const row = await this.deps.db.getFirstAsync<ScriptRow>('SELECT * FROM scripts WHERE id = ? AND deleted_at IS NULL', [id]);
    return row ? toScript(row) : null;
  }

  /**
   * `folderId`: omitted = every folder, a string = that folder only, `null` = scripts in "No folder".
   */
  async list(opts: { query?: string; favoritesOnly?: boolean; sort?: ScriptSort; folderId?: string | null; limit?: number } = {}): Promise<Script[]> {
    const where = ['deleted_at IS NULL'];
    const params: SqlValue[] = [];
    if (opts.favoritesOnly) where.push('favorite = 1');
    if (opts.folderId === null) where.push('folder_id IS NULL');
    else if (opts.folderId !== undefined) {
      where.push('folder_id = ?');
      params.push(opts.folderId);
    }
    const order = opts.sort === 'recent' ? 'COALESCE(last_opened_at, updated_at) DESC' : 'updated_at DESC';
    // A limit only applies in SQL when nothing is filtered or re-sorted in JS below.
    const sqlLimit = opts.limit != null && !opts.query?.trim() && opts.sort !== 'title' ? ` LIMIT ${Math.max(0, Math.floor(opts.limit))}` : '';
    const rows = await this.deps.db.getAllAsync<ScriptRow>(
      `SELECT * FROM scripts WHERE ${where.join(' AND ')} ORDER BY ${order}${sqlLimit}`,
      params,
    );
    let scripts = rows.map(toScript);
    // Search and title sort run here, not in SQL: SQLite's LIKE / NOCASE only fold ASCII, so "écrire"
    // missed "Écrire", a pointed Hebrew title missed a plain query, and non-Latin titles sorted last.
    const q = opts.query?.trim() ?? '';
    if (q) {
      const key = searchKey(q).trim();
      scripts = scripts.filter((sc) => matchesQuery(sc, q, key));
    }
    if (opts.sort === 'title') scripts.sort((a, b) => TITLE_COLLATOR.compare(a.title, b.title));
    return opts.limit != null ? scripts.slice(0, Math.max(0, opts.limit)) : scripts;
  }

  async update(id: string, patch: Partial<Pick<Script, 'title' | 'body' | 'favorite'>>): Promise<void> {
    const sets: string[] = [];
    const params: SqlValue[] = [];
    if (patch.title !== undefined) {
      sets.push('title = ?');
      params.push(stripNul(patch.title));
    }
    if (patch.body !== undefined) {
      sets.push('body = ?');
      params.push(stripNul(patch.body));
    }
    if (patch.favorite !== undefined) {
      sets.push('favorite = ?');
      params.push(patch.favorite ? 1 : 0);
    }
    if (sets.length === 0) return;
    // Favoriting is organization, not editing: only text changes move "Last edited".
    if (patch.title !== undefined || patch.body !== undefined) {
      sets.push('updated_at = ?');
      params.push(this.deps.now());
    }
    params.push(id);
    await this.deps.db.runAsync(`UPDATE scripts SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  /** Moving is organization, not editing: `updated_at` (and the "Last edited" sort) is unchanged. */
  async moveToFolder(id: string, folderId: string | null): Promise<void> {
    await this.deps.db.runAsync('UPDATE scripts SET folder_id = ? WHERE id = ?', [folderId, id]);
  }

  async markOpened(id: string): Promise<void> {
    await this.deps.db.runAsync('UPDATE scripts SET last_opened_at = ? WHERE id = ?', [this.deps.now(), id]);
  }

  /** The copy keeps the original's folder and star, so it shows in the filter the original was found in. */
  async duplicate(id: string, copySuffix: string): Promise<Script | null> {
    const s = await this.get(id);
    if (!s) return null;
    return this.create({ title: `${s.title} ${copySuffix}`.trim(), body: s.body, folderId: s.folderId, favorite: s.favorite });
  }

  /** Soft delete so an accidental delete can be undone from the snackbar. */
  async remove(id: string): Promise<void> {
    await this.deps.db.runAsync('UPDATE scripts SET deleted_at = ? WHERE id = ?', [this.deps.now(), id]);
  }

  async restore(id: string): Promise<void> {
    await this.deps.db.runAsync('UPDATE scripts SET deleted_at = NULL WHERE id = ?', [id]);
  }

  /** Permanently remove scripts soft-deleted before the cutoff. */
  async purgeDeleted(olderThan: number): Promise<number> {
    const r = await this.deps.db.runAsync('DELETE FROM scripts WHERE deleted_at IS NOT NULL AND deleted_at < ?', [olderThan]);
    await this.deps.db.runAsync('DELETE FROM script_versions WHERE script_id NOT IN (SELECT id FROM scripts)', []);
    return r.changes;
  }

  // ----- Versions (AI rewrites are always recoverable) -----

  async addVersion(scriptId: string, rawBody: string, source: string): Promise<ScriptVersionRow> {
    // Same backstop as create/update: iOS SQLite would cut the snapshot at a NUL.
    const body = stripNul(rawBody);
    // A copy of the newest version adds nothing restorable, and every extra row pushes an older,
    // distinct version out of the capped history: return the stored row instead.
    const newest = await this.deps.db.getFirstAsync<VersionDbRow>(
      'SELECT * FROM script_versions WHERE script_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
      [scriptId],
    );
    if (newest && newest.body === body) return toVersion(newest);
    // Never stamp a version older than the newest one: if the device clock went back, a new row would
    // sort below old ones, take the pinned "original" slot in the prune below, or be pruned at once.
    const createdAt = Math.max(this.deps.now(), (newest?.created_at ?? 0) + 1);
    const v: ScriptVersionRow = { id: this.deps.newId(), scriptId, body, source, createdAt };
    await this.deps.db.runAsync(
      'INSERT INTO script_versions (id, script_id, body, source, created_at) VALUES (?, ?, ?, ?, ?)',
      [v.id, scriptId, body, source, v.createdAt],
    );
    await this.pruneVersions(scriptId);
    return v;
  }

  /**
   * Keep at most MAX_STORED_VERSIONS per script: the oldest (the user's original text, which must
   * stay restorable) plus the newest MAX_STORED_VERSIONS - 1.
   */
  private async pruneVersions(scriptId: string): Promise<void> {
    await this.deps.db.runAsync(
      `DELETE FROM script_versions WHERE script_id = ?
         AND id <> (SELECT id FROM script_versions WHERE script_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 1)
         AND id NOT IN (
           SELECT id FROM script_versions WHERE script_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?)`,
      [scriptId, scriptId, scriptId, MAX_STORED_VERSIONS - 1],
    );
  }

  async listVersions(scriptId: string): Promise<ScriptVersionRow[]> {
    const rows = await this.deps.db.getAllAsync<VersionDbRow>(
      'SELECT * FROM script_versions WHERE script_id = ? ORDER BY created_at DESC, rowid DESC',
      [scriptId],
    );
    return rows.map(toVersion);
  }

  // ----- Backup (export / merge import) -----

  /** Every live (not soft-deleted) script and its versions, oldest first. */
  async exportAll(): Promise<{ scripts: Script[]; versions: ScriptVersionRow[] }> {
    const scripts = await this.deps.db.getAllAsync<ScriptRow>('SELECT * FROM scripts WHERE deleted_at IS NULL ORDER BY created_at ASC, rowid ASC', []);
    const versions = await this.deps.db.getAllAsync<VersionDbRow>(
      `SELECT v.* FROM script_versions v JOIN scripts s ON s.id = v.script_id
       WHERE s.deleted_at IS NULL ORDER BY v.created_at ASC, v.rowid ASC`,
      [],
    );
    return { scripts: scripts.map(toScript), versions: versions.map(toVersion) };
  }

  /** Ids of every stored script and version, including soft-deleted ones, so an import never collides. */
  async existingIds(): Promise<{ scripts: Map<string, Pick<Script, 'title' | 'body' | 'updatedAt'> & { deleted: boolean }>; versions: Set<string> }> {
    const s = await this.deps.db.getAllAsync<{ id: string; title: string; body: string; updated_at: number; deleted_at: number | null }>(
      'SELECT id, title, body, updated_at, deleted_at FROM scripts',
      [],
    );
    const v = await this.deps.db.getAllAsync<{ id: string }>('SELECT id FROM script_versions', []);
    return {
      scripts: new Map(s.map((r) => [r.id, { title: r.title, body: r.body, updatedAt: r.updated_at, deleted: r.deleted_at != null }])),
      versions: new Set(v.map((r) => r.id)),
    };
  }

  /** Bring back a soft-deleted script with the content from a backup (same id). */
  async restoreImported(s: Script): Promise<void> {
    await this.deps.db.runAsync(
      `UPDATE scripts SET title = ?, body = ?, favorite = ?, created_at = ?, updated_at = ?, last_opened_at = ?, folder_id = ?, deleted_at = NULL
       WHERE id = ?`,
      [s.title, s.body, s.favorite ? 1 : 0, s.createdAt, s.updatedAt, s.lastOpenedAt, s.folderId, s.id],
    );
  }

  /** Insert an imported script exactly as given (ids are already conflict-free). */
  async insertImported(s: Script): Promise<void> {
    await this.deps.db.runAsync(
      `INSERT INTO scripts (id, title, body, favorite, created_at, updated_at, last_opened_at, folder_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [s.id, s.title, s.body, s.favorite ? 1 : 0, s.createdAt, s.updatedAt, s.lastOpenedAt, s.folderId],
    );
  }

  /**
   * Apply the version cap to scripts that received imported versions (insertImportedVersion does not
   * prune, so a backup can bring more than MAX_STORED_VERSIONS). Call after the inserts.
   */
  async capImportedVersions(scriptIds: Iterable<string>): Promise<void> {
    for (const id of new Set(scriptIds)) await this.pruneVersions(id);
  }

  async insertImportedVersion(v: ScriptVersionRow): Promise<void> {
    await this.deps.db.runAsync('INSERT INTO script_versions (id, script_id, body, source, created_at) VALUES (?, ?, ?, ?, ?)', [
      v.id,
      v.scriptId,
      v.body,
      v.source,
      v.createdAt,
    ]);
  }
}

interface VersionDbRow {
  id: string;
  script_id: string;
  body: string;
  source: string;
  created_at: number;
}

const toVersion = (r: VersionDbRow): ScriptVersionRow => ({ id: r.id, scriptId: r.script_id, body: r.body, source: r.source, createdAt: r.created_at });

export interface Folder {
  id: string;
  name: string;
  createdAt: number;
  sortOrder: number;
}

export interface FolderWithCount extends Folder {
  /** Live (not soft-deleted) scripts in the folder. */
  scriptCount: number;
}

interface FolderRow {
  id: string;
  name: string;
  created_at: number;
  sort_order: number;
}

const toFolder = (r: FolderRow): Folder => ({ id: r.id, name: r.name, createdAt: r.created_at, sortOrder: r.sort_order });

export const FOLDER_NAME_MAX = 40;

/**
 * Invisible characters dropped from folder names (JS \s matches none of them), following Unicode's
 * Default_Ignorable_Code_Point: those search drops, the LTR/RTL marks and bidi embedding, override and isolate
 * controls, the Arabic letter mark, combining grapheme joiner, Hangul fillers, Khmer inherent vowels, invisible
 * math operators, deprecated format controls, unassigned specials, shorthand and musical format controls, and
 * the language tag and unassigned plane-14 code points.
 * Not listed here because some sequences need them: zero-width (non-)joiners (EDGE_JOINERS_RE), tag characters
 * and variation selectors (stripStraySelectors), and the Mongolian selectors (MONGOLIAN_SELECTORS_RE).
 */
const FOLDER_INVISIBLE_RE = new RegExp(
  `[${INVISIBLE_FORMAT_CHARS}\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u200E\\u200F\\u202A-\\u202E\\u2061-\\u206F\\u3164\\uFFA0\\uFFF0-\\uFFF8` +
    `\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E001F}\\u{E0080}-\\u{E00FF}\\u{E01F0}-\\u{E0FFF}]`,
  'gu',
);
/**
 * Mongolian free variation selectors and vowel separator (U+180B-180F) pick a letter's form after a Mongolian
 * letter, so they are kept there; anywhere else they show nothing and go.
 */
const MONGOLIAN_SELECTORS_RE = /(^|[^\u1820-\u18AA\u180B-\u180F])[\u180B-\u180F]+/g;
/** A tag sequence on the black flag (group 1: the England, Scotland and Wales flags), or a tag character outside one. */
const TAGS_RE = /(\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]+\u{E007F})|[\u{E0020}-\u{E007F}]/gu;
/**
 * The text/emoji selectors (U+FE0E, U+FE0F) mean something right after a symbol that has both styles, or
 * between a keycap base and U+20E3. Explicit ranges: not every JS engine supports \p{Extended_Pictographic}.
 */
const STRAY_EMOJI_SELECTOR_RE =
  /(?<![\u00A9\u00AE\u203C\u2049\u2122\u2139\u2194-\u21AA\u2300-\u23FF\u24C2\u25A0-\u27BF\u2934\u2935\u2B00-\u2BFF\u3030\u303D\u3297\u3299\u{1F000}-\u{1FAFF}])[\uFE0E\uFE0F](?!(?<=[0-9#*].)\u20E3)/gu;
/** The other variation selectors pick a glyph variant of a CJK ideograph (Japanese names use them). */
const IDEOGRAPH_SELECTORS = '\\uFE00-\\uFE0D\\u{E0100}-\\u{E01EF}';
const STRAY_IDEOGRAPH_SELECTOR_RE = new RegExp(
  `(?<![\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF\\u{20000}-\\u{3FFFF}])[${IDEOGRAPH_SELECTORS}]`,
  'gu',
);
const IDEOGRAPH_SELECTORS_RE = new RegExp(`[${IDEOGRAPH_SELECTORS}]`, 'gu');
/** Drops tag characters and variation selectors where they show nothing, so look-alike names are one name. */
const stripStraySelectors = (s: string): string =>
  s.replace(TAGS_RE, '$1').replace(STRAY_EMOJI_SELECTOR_RE, '').replace(STRAY_IDEOGRAPH_SELECTOR_RE, '');
/**
 * Zero-width (non-)joiners at the start or end of the name or of a word join nothing, so they go too.
 * Between two characters they are kept: they change emoji sequences and Persian or Indic shaping.
 */
const EDGE_JOINERS_RE = /(^|\s)[\u200C\u200D]+|[\u200C\u200D]+(?=\s|$)/g;
const tidyFolderName = (s: string): string => s.replace(EDGE_JOINERS_RE, '$1').replace(/\s+/g, ' ').trim();

/**
 * Trim, collapse whitespace and cap the length of a user-entered folder name. The name is stored
 * composed (NFC), so 'Café' typed with a combining accent is stored like the precomposed one.
 * Invisible format characters, U+0000 (see stripNul) and stray tags or variation selectors are removed,
 * so 'Ideas' + U+200B is the name 'Ideas' and a name made only of them is empty.
 */
export function normalizeFolderName(name: string): string {
  const stripped = stripNul(name).normalize('NFC').replace(FOLDER_INVISIBLE_RE, '').replace(MONGOLIAN_SELECTORS_RE, '$1');
  // Composed again: a removed character between a letter and its accent leaves them decomposed.
  const visible = stripStraySelectors(stripped).normalize('NFC');
  const cut = sliceUnits(tidyFolderName(visible), FOLDER_NAME_MAX);
  // Stripped again: the cap can cut a flag or a keycap and leave its first half behind.
  return tidyFolderName(stripStraySelectors(cut)).normalize('NFC');
}

/**
 * Comparison key for folder names: letter case is ignored (in every script, not only ASCII).
 * Locale-independent, so a Turkish device does not treat 'Ideas' and 'ideas' as different names.
 * Composed and decomposed accents compare equal (normalizeFolderName composes, which also covers
 * names stored before they were normalized). The Turkish I's fold like search does: 'İ' lowercases
 * to 'i' + U+0307 and dotless 'ı' has no other case partner, so both become 'i'.
 * Accents stay significant: 'Cafe' and 'Café' are different names. Invisible format characters
 * do not count (normalizeFolderName removes them), and neither does the glyph variant of an ideograph.
 */
export const folderNameKey = (name: string): string =>
  normalizeFolderName(name).replace(IDEOGRAPH_SELECTORS_RE, '').toLowerCase().replace(/i\u0307/g, 'i').replace(/\u0131/g, 'i');

/** Another folder already has this name (ignoring letter case). */
export class FolderNameTakenError extends Error {
  constructor() {
    super('A folder with this name already exists');
    this.name = 'FolderNameTakenError';
  }
}

export class FolderRepository {
  constructor(private readonly deps: Deps) {}

  /** Throws FolderNameTakenError when a folder other than `exceptId` already has this name. */
  private async assertNameFree(clean: string, exceptId?: string): Promise<void> {
    const key = folderNameKey(clean);
    // SQLite's lower() only folds ASCII, so the comparison runs here.
    const rows = await this.deps.db.getAllAsync<{ id: string; name: string }>('SELECT id, name FROM folders', []);
    if (rows.some((r) => r.id !== exceptId && folderNameKey(r.name) === key)) throw new FolderNameTakenError();
  }

  async create(name: string): Promise<Folder> {
    const clean = normalizeFolderName(name);
    if (!clean) throw new Error('Folder name is empty');
    await this.assertNameFree(clean);
    const max = await this.deps.db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM folders', []);
    const folder: Folder = { id: this.deps.newId(), name: clean, createdAt: this.deps.now(), sortOrder: (max?.m ?? -1) + 1 };
    await this.insert(folder);
    return folder;
  }

  /** Insert a folder exactly as given (used by import; ids are already conflict-free). */
  async insert(f: Folder): Promise<void> {
    await this.deps.db.runAsync('INSERT INTO folders (id, name, created_at, sort_order) VALUES (?, ?, ?, ?)', [f.id, f.name, f.createdAt, f.sortOrder]);
  }

  async get(id: string): Promise<Folder | null> {
    const row = await this.deps.db.getFirstAsync<FolderRow>('SELECT * FROM folders WHERE id = ?', [id]);
    return row ? toFolder(row) : null;
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = normalizeFolderName(name);
    if (!clean) return;
    await this.assertNameFree(clean, id);
    await this.deps.db.runAsync('UPDATE folders SET name = ? WHERE id = ?', [clean, id]);
  }

  /**
   * Deletes only the folder. Its scripts (including soft-deleted ones awaiting
   * undo) move to "No folder" first, so no script is ever lost with a folder.
   */
  async remove(id: string): Promise<void> {
    await this.deps.db.runAsync('UPDATE scripts SET folder_id = NULL WHERE folder_id = ?', [id]);
    await this.deps.db.runAsync('DELETE FROM folders WHERE id = ?', [id]);
  }

  async list(): Promise<Folder[]> {
    const rows = await this.deps.db.getAllAsync<FolderRow>('SELECT * FROM folders ORDER BY sort_order ASC, created_at ASC', []);
    return rows.map(toFolder);
  }

  async listWithCounts(): Promise<FolderWithCount[]> {
    const rows = await this.deps.db.getAllAsync<FolderRow & { script_count: number }>(
      `SELECT f.*, (SELECT COUNT(*) FROM scripts s WHERE s.folder_id = f.id AND s.deleted_at IS NULL) AS script_count
       FROM folders f ORDER BY f.sort_order ASC, f.created_at ASC`,
      [],
    );
    return rows.map((r) => ({ ...toFolder(r), scriptCount: Number(r.script_count) }));
  }

  /** Used by "Delete all my data". */
  async clearAll(): Promise<void> {
    await this.deps.db.runAsync('UPDATE scripts SET folder_id = NULL WHERE folder_id IS NOT NULL', []);
    await this.deps.db.runAsync('DELETE FROM folders', []);
  }
}

export type RecordingStatusRow = 'ready' | 'recovered';

export interface Recording {
  id: string;
  scriptId: string | null;
  fileName: string;
  durationMs: number;
  width: number | null;
  height: number | null;
  createdAt: number;
  cues: Cue[] | null;
  captionStyle: CaptionStyleId | null;
  captionPosition: CaptionPosition;
  savedToLibrary: boolean;
  status: RecordingStatusRow;
  /** Saved without sound: the separately captured audio could not be merged (kept beside the file). */
  audioMissing: boolean;
  /** Marked as the best take of its script (at most one per script). */
  isBest: boolean;
  /** The creator's own note on the take ("good energy, flubbed line 3"). Never sent anywhere. */
  note: string | null;
}

/**
 * A take for lists (Home, Takes): everything but the caption text, which can be large per take.
 * `scriptTitle` is the title of its script while that script exists (not deleted), else null.
 */
export type RecordingSummary = Omit<Recording, 'cues'> & { hasCues: boolean; scriptTitle: string | null };

interface RecordingRow {
  id: string;
  script_id: string | null;
  file_name: string;
  duration_ms: number;
  width: number | null;
  height: number | null;
  created_at: number;
  captions_json: string | null;
  caption_style: string | null;
  caption_position: string;
  saved_to_library: number;
  status: string;
  audio_missing?: number;
  is_best?: number;
  note?: string | null;
}

/**
 * Where the storage layer reports a corrupt row it had to read around (codes only, never content).
 * The diagnostics log registers itself here, so storage does not depend on the services layer.
 */
let reportStorageIssue: (code: string) => void = () => {};
export function setStorageIssueReporter(report: (code: string) => void): void {
  reportStorageIssue = report;
}

function parseCues(json: string | null): Cue[] | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    if (Array.isArray(v)) return (v as Cue[]).map(sanitizeCue);
  } catch {
    // Falls through: the parse error quotes part of the caption text, so it is not logged.
  }
  // Unreadable captions show as "no captions"; the log says why instead of failing silently.
  try {
    reportStorageIssue('captions_json_invalid');
  } catch {
    // Reporting must never break reading the take.
  }
  return null;
}

/**
 * The characters JavaScript's String.prototype.trim removes (whitespace and line terminators), as an
 * SQL char() list, so the SQL check below trims exactly what hasCaptionText trims.
 */
const JS_TRIM_CHARS_SQL =
  'char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)';

/**
 * SQL for "this take has captions to show", the same answer as hasCaptionText(parseCues(...)):
 * stored JSON that is a list with at least one cue whose text is not blank. Missing, corrupt or
 * non-list JSON is no captions (parseCues reads it as null), and so are captions saved before blank
 * cues were dropped on save whose every text is blank. Each cue's text is read by its path in the
 * whole document, so a list item that is not an object reads as no text instead of an SQL error.
 */
const HAS_CAPTION_TEXT_SQL = `(CASE WHEN r.captions_json IS NOT NULL AND r.captions_json NOT IN ('', '[]')
           AND json_valid(r.captions_json) AND json_type(r.captions_json) = 'array'
         THEN EXISTS (SELECT 1 FROM json_each(r.captions_json) c
           WHERE json_type(r.captions_json, c.fullkey || '.text') = 'text'
             AND trim(json_extract(r.captions_json, c.fullkey || '.text'), ${JS_TRIM_CHARS_SQL}) <> '')
         ELSE 0 END)`;

const toRecording = (r: RecordingRow): Recording => ({
  id: r.id,
  scriptId: r.script_id,
  fileName: r.file_name,
  durationMs: r.duration_ms,
  width: r.width,
  height: r.height,
  createdAt: r.created_at,
  cues: parseCues(r.captions_json),
  captionStyle: isCaptionStyleId(r.caption_style) ? r.caption_style : null,
  captionPosition: r.caption_position === 'upper' || r.caption_position === 'middle' ? r.caption_position : 'lower',
  savedToLibrary: r.saved_to_library === 1,
  status: r.status === 'recovered' ? 'recovered' : 'ready',
  audioMissing: r.audio_missing === 1,
  isBest: r.is_best === 1,
  note: r.note ?? null,
});

/** Longest take note kept (a sentence or two; the field is not a document). */
export const TAKE_NOTE_MAX = 280;

/**
 * Whitespace and every default-ignorable character (joiners, bidi controls, selectors, tags): a note with
 * nothing else shows as blank.
 */
const BLANK_NOTE_RE = new RegExp(
  `^[\\s${INVISIBLE_FORMAT_CHARS}\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200C-\\u200F\\u202A-\\u202E` +
    `\\u2060-\\u206F\\u3164\\uFE00-\\uFE0F\\uFFA0\\uFFF0-\\uFFF8\\u{1BCA0}-\\u{1BCA3}\\u{1D173}-\\u{1D17A}\\u{E0000}-\\u{E0FFF}]*$`,
  'u',
);

/**
 * Whitespace collapsed, U+0000 removed (see stripNul) and capped; null when nothing visible is left.
 * Invisible characters inside a real note are kept: emoji sequences and Persian shaping need them.
 */
export function normalizeTakeNote(note: string): string | null {
  const v = sliceUnits(stripNul(note).replace(/\s+/g, ' ').trim(), TAKE_NOTE_MAX).trim();
  return BLANK_NOTE_RE.test(v) ? null : v;
}

export class RecordingRepository {
  constructor(private readonly deps: Deps) {}

  /**
   * Registers a take. If its file is already registered, keeps that take (check the returned id) and
   * fills in what this save knows: its script when the take has none, 'ready' when this save is
   * ready, and this save's audio flag when the take was only recovered (also its length and size
   * when recovery could not read them). Returns the take as stored. `createdAt` defaults to now; a
   * recovered take passes its file's time so it is dated when it was recorded.
   */
  async add(
    input: Omit<Recording, 'id' | 'createdAt' | 'cues' | 'captionStyle' | 'captionPosition' | 'savedToLibrary' | 'audioMissing' | 'isBest' | 'note'> & {
      id?: string;
      audioMissing?: boolean;
      createdAt?: number;
    },
  ): Promise<Recording> {
    const rec: Recording = {
      ...input,
      audioMissing: input.audioMissing ?? false,
      id: input.id ?? this.deps.newId(),
      createdAt: input.createdAt ?? this.deps.now(),
      cues: null,
      captionStyle: null,
      captionPosition: 'lower',
      savedToLibrary: false,
      isBest: false,
      note: null,
    };
    // file_name is UNIQUE: a file registered meanwhile (orphan recovery racing the take's own save)
    // resolves to that take instead of failing the save. A duplicate id still throws. On a conflict
    // the SET expressions read the existing row's values as they were before this update.
    // RETURNING gives the stored row in both cases, in the same statement (no window for a race).
    const row = await this.deps.db.getFirstAsync<RecordingRow>(
      `INSERT INTO recordings (id, script_id, file_name, duration_ms, width, height, created_at, status, audio_missing)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(file_name) DO UPDATE SET
         script_id = COALESCE(script_id, excluded.script_id),
         status = CASE WHEN excluded.status = 'ready' THEN 'ready' ELSE status END,
         audio_missing = CASE WHEN status = 'recovered' THEN excluded.audio_missing ELSE audio_missing END,
         duration_ms = CASE WHEN status = 'recovered' AND COALESCE(duration_ms, 0) = 0 THEN excluded.duration_ms ELSE duration_ms END,
         width = CASE WHEN status = 'recovered' AND width IS NULL THEN excluded.width ELSE width END,
         height = CASE WHEN status = 'recovered' AND height IS NULL THEN excluded.height ELSE height END
       RETURNING *`,
      [rec.id, rec.scriptId, rec.fileName, rec.durationMs, rec.width, rec.height, rec.createdAt, rec.status, rec.audioMissing ? 1 : 0],
    );
    if (!row) throw new Error('recording insert returned no row');
    // The stored row, also when the same id and file were registered before (merged, not inserted).
    return toRecording(row);
  }

  async get(id: string): Promise<Recording | null> {
    const row = await this.deps.db.getFirstAsync<RecordingRow>('SELECT * FROM recordings WHERE id = ?', [id]);
    return row ? toRecording(row) : null;
  }

  /**
   * Lists without the caption JSON (hundreds of long captioned takes would otherwise be parsed on
   * every focus of the Takes screen). `hasCues` is true when a saved caption has text (hasCaptionText).
   */
  async listSummaries(opts: { limit?: number; scriptId?: string } = {}): Promise<RecordingSummary[]> {
    const limit = opts.limit != null ? ` LIMIT ${Math.max(0, Math.floor(opts.limit))}` : '';
    const where = opts.scriptId !== undefined ? ' WHERE r.script_id = ?' : '';
    const rows = await this.deps.db.getAllAsync<Omit<RecordingRow, 'captions_json'> & { has_cues: number; script_title: string | null }>(
      `SELECT r.id, r.script_id, r.file_name, r.duration_ms, r.width, r.height, r.created_at, r.caption_style, r.caption_position,
         r.saved_to_library, r.status, r.audio_missing, r.is_best, r.note,
         ${HAS_CAPTION_TEXT_SQL} AS has_cues, s.title AS script_title
       FROM recordings r LEFT JOIN scripts s ON s.id = r.script_id AND s.deleted_at IS NULL${where}
       ORDER BY r.created_at DESC${limit}`,
      opts.scriptId !== undefined ? [opts.scriptId] : [],
    );
    return rows.map(({ script_title, has_cues, ...r }) => {
      const { cues: _cues, ...rest } = toRecording({ ...r, captions_json: null });
      return { ...rest, hasCues: has_cues === 1, scriptTitle: script_title ?? null };
    });
  }

  /** How many takes a script has (the editor's "Takes" chip). */
  async countForScript(scriptId: string): Promise<number> {
    const row = await this.deps.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM recordings WHERE script_id = ?', [scriptId]);
    return Number(row?.n ?? 0);
  }

  async getByFileName(fileName: string): Promise<Recording | null> {
    const row = await this.deps.db.getFirstAsync<RecordingRow>('SELECT * FROM recordings WHERE file_name = ?', [fileName]);
    return row ? toRecording(row) : null;
  }

  async list(opts: { limit?: number } = {}): Promise<Recording[]> {
    const limit = opts.limit != null ? ` LIMIT ${Math.max(0, Math.floor(opts.limit))}` : '';
    const rows = await this.deps.db.getAllAsync<RecordingRow>(`SELECT * FROM recordings ORDER BY created_at DESC${limit}`, []);
    return rows.map(toRecording);
  }

  async knownFileNames(): Promise<Set<string>> {
    const rows = await this.deps.db.getAllAsync<{ file_name: string }>('SELECT file_name FROM recordings', []);
    return new Set(rows.map((r) => r.file_name));
  }

  async saveCaptions(id: string, cues: Cue[], style: CaptionStyleId, position: CaptionPosition = 'lower'): Promise<void> {
    await this.deps.db.runAsync('UPDATE recordings SET captions_json = ?, caption_style = ?, caption_position = ? WHERE id = ?', [
      JSON.stringify(cues),
      style,
      position,
      id,
    ]);
  }

  /**
   * The take now lives in `fileName` with its sound merged (Restore sound), not yet saved to Photos.
   * False if the take is gone.
   */
  async replaceWithMerged(id: string, fileName: string): Promise<boolean> {
    if (!(await this.deps.db.getFirstAsync<{ id: string }>('SELECT id FROM recordings WHERE id = ?', [id]))) return false;
    // file_name is UNIQUE. A row already naming this take's merged file was registered by orphan
    // recovery after an interrupted earlier merge of this same take; the file now belongs to this
    // take, so only that duplicate row goes (the file is kept).
    await this.deps.db.runAsync('DELETE FROM recordings WHERE file_name = ? AND id != ?', [fileName, id]);
    // saved_to_library described the replaced (silent) file: the copy in Photos has no sound, and
    // the merged file was never saved there (a leftover row's mark is not kept either: the merge
    // rewrote that file). Otherwise Export says "Already saved to Photos" for a take that is not.
    const r = await this.deps.db.runAsync('UPDATE recordings SET file_name = ?, audio_missing = 0, saved_to_library = 0 WHERE id = ?', [
      fileName,
      id,
    ]);
    return r.changes > 0;
  }

  /**
   * Marks (or unmarks) the best take. Marking one clears the mark on the script's other takes;
   * a take without a script is only compared with itself.
   */
  async setBest(id: string, best: boolean): Promise<void> {
    if (best) {
      await this.deps.db.runAsync(
        'UPDATE recordings SET is_best = 0 WHERE is_best = 1 AND id != ? AND script_id IS NOT NULL AND script_id = (SELECT script_id FROM recordings WHERE id = ?)',
        [id, id],
      );
    }
    await this.deps.db.runAsync('UPDATE recordings SET is_best = ? WHERE id = ?', [best ? 1 : 0, id]);
  }

  /** Saves the note (whitespace collapsed, capped at TAKE_NOTE_MAX); empty clears it. */
  async setNote(id: string, note: string): Promise<string | null> {
    const v = normalizeTakeNote(note);
    await this.deps.db.runAsync('UPDATE recordings SET note = ? WHERE id = ?', [v, id]);
    return v;
  }

  async markSavedToLibrary(id: string): Promise<void> {
    await this.deps.db.runAsync('UPDATE recordings SET saved_to_library = 1 WHERE id = ?', [id]);
  }

  async remove(id: string): Promise<void> {
    await this.deps.db.runAsync('DELETE FROM recordings WHERE id = ?', [id]);
  }
}

/** Prefix of free-tier usage counters in the key/value store; they survive "Delete all my data". */
export const USAGE_KEY_PREFIX = 'usage.';

/** A usage counter read from storage: a finite non-negative integer, anything else counts as 0. */
export function toUsageCount(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/** JSON key/value store for settings, usage counters and cached state. */
export class KeyValueStore {
  constructor(private readonly db: SqlExecutor) {}

  async get<T>(key: string, fallback: T): Promise<T> {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  async set<T>(key: string, value: T): Promise<void> {
    await this.db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
      key,
      JSON.stringify(value),
    ]);
  }

  /**
   * Adds `by` to a counter in one statement, so two increments at once both count. A stored value
   * that is not a plain non-negative integer (corrupt, negative, fractional, too large) counts as 0;
   * the result is never below 0.
   */
  async increment(key: string, by = 1): Promise<number> {
    const step = Number.isFinite(by) ? Math.trunc(by) : 0;
    const row = await this.db.getFirstAsync<{ value: string }>(
      `INSERT INTO kv (key, value) VALUES (?, CAST(MAX(0, CAST(? AS INTEGER)) AS TEXT))
       ON CONFLICT(key) DO UPDATE SET value = CAST(MAX(0,
         CASE WHEN value GLOB '[0-9]*' AND value NOT GLOB '*[^0-9]*' AND length(value) <= 15 THEN CAST(value AS INTEGER) ELSE 0 END
         + CAST(? AS INTEGER)) AS TEXT)
       RETURNING value`,
      [key, step, step],
    );
    return toUsageCount(Number(row?.value ?? 0));
  }

  async remove(key: string): Promise<void> {
    await this.db.runAsync('DELETE FROM kv WHERE key = ?', [key]);
  }

  /** Removes a key in one statement; true for the one caller that actually removed it. */
  async removeIfPresent(key: string): Promise<boolean> {
    return (await this.db.getFirstAsync<{ key: string }>('DELETE FROM kv WHERE key = ? RETURNING key', [key])) != null;
  }

  async keys(prefix: string): Promise<string[]> {
    const rows = await this.db.getAllAsync<{ key: string }>("SELECT key FROM kv WHERE key LIKE ? ESCAPE '\\' ORDER BY key", [`${escapeLike(prefix)}%`]);
    return rows.map((r) => r.key);
  }

  async clearAll(): Promise<void> {
    await this.db.runAsync('DELETE FROM kv', []);
  }

  /** Deletes every key except those starting with one of `prefixes` (e.g. free-tier usage counters). */
  async clearAllExcept(prefixes: string[]): Promise<void> {
    const keep = prefixes.map(() => "key NOT LIKE ? ESCAPE '\\'").join(' AND ');
    await this.db.runAsync(`DELETE FROM kv${keep ? ` WHERE ${keep}` : ''}`, prefixes.map((p) => `${escapeLike(p)}%`));
  }
}
