/**
 * @jest-environment node
 */
import { BACKUP_FORMAT, BACKUP_VERSION, BackupError, backupFileName, collectBackup, importBackup, parseBackup, planMerge, serializeBackup } from '../backup';
import { migrate } from '../migrations';
import { FolderRepository, MAX_STORED_VERSIONS, ScriptRepository } from '../repositories';
import { createTestDb } from './nodeSqlite';

async function setup(prefix: string) {
  const db = createTestDb();
  await migrate(db);
  let t = 1000;
  let n = 0;
  const deps = { db, now: () => (t += 10), newId: () => `${prefix}${++n}` };
  return { db, scripts: new ScriptRepository(deps), folders: new FolderRepository(deps) };
}

/** The same repositories with a BEGIN/COMMIT/ROLLBACK transaction, as the app's exclusive one. */
async function transactional(prefix: string) {
  const r = await setup(prefix);
  return {
    ...r,
    transaction: async <T,>(fn: (x: typeof r) => Promise<T>): Promise<T> => {
      await r.db.execAsync('BEGIN');
      try {
        const out = await fn(r);
        await r.db.execAsync('COMMIT');
        return out;
      } catch (e) {
        await r.db.execAsync('ROLLBACK');
        throw e;
      }
    },
  };
}

/** A device with two folders, three scripts (one soft-deleted) and version history. */
async function seeded(prefix = 'id') {
  const repos = await setup(prefix);
  const hooks = await repos.folders.create('Hooks');
  await repos.folders.create('Empty');
  const a = await repos.scripts.create({ title: 'Hook one', body: 'Stop scrolling — שלום', folderId: hooks.id });
  await repos.scripts.update(a.id, { favorite: true });
  await repos.scripts.addVersion(a.id, 'older draft', 'before_ai');
  const b = await repos.scripts.create({ title: 'Loose', body: 'no folder' });
  const trashed = await repos.scripts.create({ title: 'Trashed', body: 'x' });
  await repos.scripts.remove(trashed.id);
  return { repos, a, b };
}

const fresh = () => {
  let n = 0;
  return () => `new${++n}`;
};

describe('backup format', () => {
  it('round-trips scripts, versions and folders without loss', async () => {
    const { repos } = await seeded();
    const data = await collectBackup(repos);
    expect(data.scripts.map((s) => s.title)).toEqual(['Hook one', 'Loose']); // soft-deleted excluded
    expect(data.versions).toHaveLength(1);
    expect(data.folders.map((f) => f.name)).toEqual(['Hooks', 'Empty']);

    const text = serializeBackup(data, 1234);
    const json = JSON.parse(text);
    expect(json).toMatchObject({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: 1234 });
    expect(parseBackup(text)).toEqual(data);
  });

  it('rejects malformed input with a typed error', () => {
    const valid = JSON.parse(serializeBackup({ folders: [], scripts: [], versions: [] }, 1));
    const code = (text: string) => {
      try {
        parseBackup(text);
        return 'ok';
      } catch (e) {
        expect(e).toBeInstanceOf(BackupError);
        return (e as BackupError).code;
      }
    };
    const withScripts = (scripts: unknown[]) => JSON.stringify({ ...valid, scripts });
    const goodScript = { id: 's', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: null };

    expect(code('not json {')).toBe('invalid_json');
    expect(code('[]')).toBe('not_a_backup');
    expect(code(JSON.stringify({ ...valid, format: 'other-app' }))).toBe('not_a_backup');
    expect(code(JSON.stringify({ ...valid, version: BACKUP_VERSION + 1 }))).toBe('unsupported_version');
    expect(code(JSON.stringify({ ...valid, version: '1' }))).toBe('unsupported_version');
    expect(code(JSON.stringify({ ...valid, version: 0 }))).toBe('unsupported_version');
    expect(code(JSON.stringify({ ...valid, scripts: undefined }))).toBe('malformed');
    expect(code(withScripts([{ ...goodScript, body: 42 }]))).toBe('malformed');
    expect(code(withScripts([{ ...goodScript, id: '' }]))).toBe('malformed');
    expect(code(withScripts([{ ...goodScript, favorite: 1 }]))).toBe('malformed');
    expect(code(withScripts([goodScript, goodScript]))).toBe('malformed');
    expect(code(JSON.stringify({ ...valid, folders: [{ id: 'f', name: '   ', createdAt: 1, sortOrder: 0 }] }))).toBe('malformed');
    expect(code(withScripts([goodScript]))).toBe('ok');
  });

  it('keeps scripts whose folder is missing from the file and drops orphan versions', () => {
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      folders: [],
      scripts: [{ id: 's', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'gone' }],
      versions: [{ id: 'v', scriptId: 'missing', body: 'x', source: 'manual', createdAt: 1 }],
    });
    const data = parseBackup(text);
    expect(data.scripts[0]!.folderId).toBeNull();
    expect(data.versions).toEqual([]);
  });

  // Bug hunt round 40: older versions let a folder named only by zero-width characters be created;
  // once such names normalize to '', its backup must still restore (the folder is dropped).
  it('restores a backup with a folder named only by invisible characters, its scripts unfiled', () => {
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      folders: [
        { id: 'blank', name: '\u200B\u200B', createdAt: 1, sortOrder: 0 },
        { id: 'f', name: 'Hooks\u200B', createdAt: 1, sortOrder: 1 },
      ],
      scripts: [
        { id: 's', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'blank' },
        { id: 's2', title: 't2', body: 'b2', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'f' },
      ],
      versions: [],
    });
    const data = parseBackup(text);
    expect(data.folders.map((f) => [f.id, f.name])).toEqual([['f', 'Hooks']]);
    expect(data.scripts.map((sc) => sc.folderId)).toEqual([null, 'f']);
  });

  // Bug hunt 2026-12-21: one row dated ahead (device clock set forward) rejected the whole file.
  it('imports future-dated rows, clamping their times to now', async () => {
    const now = Date.now();
    const future = now + 3 * 24 * 60 * 60 * 1000;
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: future,
      folders: [{ id: 'f', name: 'Ahead', createdAt: future, sortOrder: 0 }],
      scripts: [
        { id: 'a', title: 'Ahead', body: 'x', favorite: false, createdAt: future, updatedAt: future, lastOpenedAt: future, folderId: 'f' },
        { id: 'b', title: 'Normal', body: 'y', favorite: false, createdAt: 1, updatedAt: 2, lastOpenedAt: null, folderId: null },
      ],
      versions: [{ id: 'v', scriptId: 'a', body: 'old', source: 'manual', createdAt: future }],
    });
    const data = parseBackup(text);
    const a = data.scripts.find((s) => s.id === 'a')!;
    for (const t of [a.createdAt, a.updatedAt, a.lastOpenedAt!, data.folders[0]!.createdAt, data.versions[0]!.createdAt]) {
      expect(t).toBeGreaterThanOrEqual(now);
      expect(t).toBeLessThan(future);
    }
    expect(data.scripts.find((s) => s.id === 'b')).toMatchObject({ createdAt: 1, updatedAt: 2 });

    const target = await setup('t');
    const result = await importBackup(target, text, fresh());
    expect(result).toEqual({ scriptsAdded: 2, foldersAdded: 1, versionsAdded: 1, skippedScripts: 0 });
    // Importing it again (a later "now" clamps to a different time) adds no copies.
    await new Promise((r) => setTimeout(r, 5));
    const again = await importBackup(target, text, fresh());
    expect(again).toMatchObject({ scriptsAdded: 0, foldersAdded: 0, versionsAdded: 0, skippedScripts: 2 });
  });

  it('still rejects times that are not non-negative integers', () => {
    const script = { id: 's', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: null };
    const file = (s: object) => JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: 1, folders: [], scripts: [s], versions: [] });
    for (const bad of [-1, 1.5, '1', null]) {
      expect(() => parseBackup(file({ ...script, updatedAt: bad }))).toThrow(BackupError);
    }
  });

  it('names export files by local date', () => {
    expect(backupFileName(new Date(2026, 0, 5))).toBe('camfident-scripts-2026-01-05.json');
  });
});

describe('import merge', () => {
  it('restores a backup into an empty device exactly', async () => {
    const { repos: source } = await seeded();
    const text = serializeBackup(await collectBackup(source), 1);
    const target = await setup('t');
    const result = await importBackup(target, text, fresh());
    expect(result).toEqual({ scriptsAdded: 2, foldersAdded: 2, versionsAdded: 1, skippedScripts: 0 });
    expect(await collectBackup(target)).toEqual(await collectBackup(source));
  });

  // Bug hunt: a backup re-saved as "UTF-8 with BOM" (Notepad, PowerShell) was refused as not a
  // backup, because Android's text read keeps the BOM and JSON.parse rejects it.
  it('imports a backup whose text starts with a byte order mark', async () => {
    const { repos: source } = await seeded();
    const text = '\uFEFF' + serializeBackup(await collectBackup(source), 1);
    const target = await setup('t');
    const result = await importBackup(target, text, fresh());
    expect(result).toEqual({ scriptsAdded: 2, foldersAdded: 2, versionsAdded: 1, skippedScripts: 0 });
    expect(await collectBackup(target)).toEqual(await collectBackup(source));
  });

  // Bug hunt 2026-12-20: the writes were not in a transaction, so a failure part way left half an import.
  it('a failure part way stores nothing, and a retry then imports everything', async () => {
    const { repos: source } = await seeded();
    const text = serializeBackup(await collectBackup(source), 1);
    const target = await transactional('t');
    const insertVersion = jest.spyOn(target.scripts, 'insertImportedVersion').mockRejectedValueOnce(new Error('disk full'));
    await expect(importBackup(target, text, fresh())).rejects.toThrow('disk full');
    expect(await target.scripts.list({ sort: 'title' })).toEqual([]);
    expect(await target.folders.list()).toEqual([]);
    insertVersion.mockRestore();
    const result = await importBackup(target, text, fresh());
    expect(result).toEqual({ scriptsAdded: 2, foldersAdded: 2, versionsAdded: 1, skippedScripts: 0 });
    expect(await collectBackup(target)).toEqual(await collectBackup(source));
  });

  // Bug hunt: imported versions were inserted with no prune, so restoring a script could leave more
  // than MAX_STORED_VERSIONS versions (Studio's version list assumes the cap).
  it('caps the versions of an imported script at MAX_STORED_VERSIONS, keeping the original and the newest', async () => {
    const versions = Array.from({ length: 40 }, (_, i) => ({ id: `v${i + 1}`, scriptId: 's1', body: `draft ${i + 1}`, source: 'manual', createdAt: i + 1 }));
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 100,
      folders: [],
      scripts: [{ id: 's1', title: 'Many drafts', body: 'final', favorite: false, createdAt: 1, updatedAt: 50, lastOpenedAt: null, folderId: null }],
      versions,
    });
    const target = await transactional('t');
    const result = await importBackup(target, text, fresh());
    expect(result.scriptsAdded).toBe(1);
    const kept = (await target.scripts.listVersions('s1')).map((v) => v.body);
    expect(kept).toHaveLength(MAX_STORED_VERSIONS);
    // Same rule as addVersion: the oldest (the user's original text) plus the newest MAX_STORED_VERSIONS - 1.
    const newest = Array.from({ length: MAX_STORED_VERSIONS - 1 }, (_, i) => `draft ${40 - i}`);
    expect(kept).toEqual([...newest, 'draft 1']);
  });

  it('caps versions when a deleted script is restored from a backup', async () => {
    const { repos, a } = await seeded();
    const backup = await collectBackup(repos);
    // 39 more versions in the backup on top of the seeded 'older draft': 40 for this script.
    for (let i = 0; i < 39; i++) {
      backup.versions.push({ id: `extra${i}`, scriptId: a.id, body: `extra ${i}`, source: 'manual', createdAt: 5000 + i });
    }
    await repos.scripts.update(a.id, { body: 'edited after backup' });
    await repos.scripts.remove(a.id);
    await importBackup(repos, serializeBackup(backup, 1), fresh());
    const kept = (await repos.scripts.listVersions(a.id)).map((v) => v.body);
    expect(kept).toHaveLength(MAX_STORED_VERSIONS);
    expect(kept[0]).toBe('extra 38');
    expect(kept[kept.length - 1]).toBe('older draft');
  });

  it('re-importing the same backup adds nothing and changes nothing', async () => {
    const { repos } = await seeded();
    const before = await collectBackup(repos);
    const result = await importBackup(repos, serializeBackup(before, 1), fresh());
    expect(result).toEqual({ scriptsAdded: 0, foldersAdded: 0, versionsAdded: 0, skippedScripts: 2 });
    expect(await collectBackup(repos)).toEqual(before);
  });

  it('never overwrites: a changed script with a known id is added as a copy with a new id', async () => {
    const { repos, a } = await seeded();
    const backup = await collectBackup(repos);
    await repos.scripts.update(a.id, { body: 'edited on this device after the backup' });

    const result = await importBackup(repos, serializeBackup(backup, 1), fresh());
    expect(result.scriptsAdded).toBe(1);
    expect((await repos.scripts.get(a.id))?.body).toBe('edited on this device after the backup');
    const all = await repos.scripts.list({ sort: 'title' });
    const restored = all.find((s) => s.body === 'Stop scrolling — שלום')!;
    expect(restored.id).toMatch(/^new/);
    // It lands in the existing "Hooks" folder (merged by name), and brings its versions under the new id.
    expect(restored.folderId).toBe(a.folderId);
    expect((await repos.scripts.listVersions(restored.id)).map((v) => v.body)).toEqual(['older draft']);
    expect((await repos.scripts.listVersions(a.id)).map((v) => v.body)).toEqual(['older draft']);
  });

  it('merges folders by name and remaps conflicting folder ids', async () => {
    const existing = {
      folders: [{ id: 'f1', name: 'Hooks', createdAt: 1, sortOrder: 0 }],
      scripts: new Map(),
      versionIds: new Set<string>(),
    };
    const plan = planMerge(
      existing,
      {
        folders: [
          { id: 'x', name: 'hooks ', createdAt: 1, sortOrder: 0 },
          { id: 'f1', name: 'Tutorials', createdAt: 1, sortOrder: 1 },
        ],
        scripts: [
          { id: 's1', title: 'a', body: '', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'x' },
          { id: 's2', title: 'b', body: '', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'f1' },
        ],
        versions: [],
      },
      fresh(),
    );
    expect(plan.folders).toEqual([{ id: 'new1', name: 'Tutorials', createdAt: 1, sortOrder: 1 }]);
    expect(plan.scripts.map((s) => [s.id, s.folderId])).toEqual([
      ['s1', 'f1'],
      ['s2', 'new1'],
    ]);
  });

  it('restores a script that was deleted after the backup was taken', async () => {
    const { repos, a } = await seeded();
    const file = serializeBackup(await collectBackup(repos), 5);
    await repos.scripts.update(a.id, { body: 'edited after backup' });
    await repos.scripts.remove(a.id);
    expect(await repos.scripts.get(a.id)).toBeNull();
    const r = await importBackup(repos, file, fresh());
    expect(r.scriptsAdded).toBe(1);
    const back = await repos.scripts.get(a.id);
    expect(back).toMatchObject({ title: 'Hook one', body: 'Stop scrolling — שלום', favorite: true });
    expect((await repos.scripts.list()).length).toBe(2);
    // The newer text the user had before deleting is kept as a version, never overwritten.
    expect((await repos.scripts.listVersions(a.id)).map((v) => v.body)).toEqual(['edited after backup', 'older draft']);
  });

  it('importing the same backup again after editing never duplicates scripts', async () => {
    const { repos, a } = await seeded();
    const file = serializeBackup(await collectBackup(repos), 5);
    await repos.scripts.update(a.id, { body: 'edited' });
    for (let i = 0; i < 3; i++) await importBackup(repos, file, fresh());
    // One original (edited) + one restored copy of the backup's version, not three.
    expect((await repos.scripts.list()).filter((s) => s.title === 'Hook one')).toHaveLength(2);
  });

  it('favoriting does not count as an edit (no duplicate on import, no reordering)', async () => {
    const { repos, a } = await seeded();
    const before = (await repos.scripts.get(a.id))!.updatedAt;
    const file = serializeBackup(await collectBackup(repos), 5);
    await repos.scripts.update(a.id, { favorite: false });
    expect((await repos.scripts.get(a.id))!.updatedAt).toBe(before);
    expect((await importBackup(repos, file, fresh())).scriptsAdded).toBe(0);
  });

  // Bug hunt 2026-12-21: ids are put in routes unencoded (`/scripts/${id}`), so a hand-edited backup
  // with an id like 'a/b' imported "successfully" but the script could never be opened.
  it('gives route-unsafe ids fresh ones, keeping folders and versions attached', async () => {
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      folders: [{ id: 'f?1', name: 'Odd', createdAt: 1, sortOrder: 0 }],
      scripts: [
        { id: 'a/b', title: 'Slash', body: 'x', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'f?1' },
        { id: 'q#1', title: 'Hash', body: 'y', favorite: false, createdAt: 1, updatedAt: 2, lastOpenedAt: null, folderId: null },
        { id: 'a%20b', title: 'Percent', body: 'z', favorite: false, createdAt: 1, updatedAt: 3, lastOpenedAt: null, folderId: null },
      ],
      versions: [{ id: 'v 1', scriptId: 'a/b', body: 'older', source: 'manual', createdAt: 1 }],
    });
    const target = await setup('t');
    const result = await importBackup(target, text, fresh());
    expect(result).toEqual({ scriptsAdded: 3, foldersAdded: 1, versionsAdded: 1, skippedScripts: 0 });

    const routeSafe = /^[A-Za-z0-9_-]{1,128}$/;
    const stored = await collectBackup(target);
    for (const row of [...stored.folders, ...stored.scripts, ...stored.versions]) expect(row.id).toMatch(routeSafe);
    const slash = stored.scripts.find((s) => s.title === 'Slash')!;
    expect(slash.folderId).toBe(stored.folders[0]!.id);
    expect((await target.scripts.listVersions(slash.id)).map((v) => v.body)).toEqual(['older']);
    expect(await target.scripts.get(slash.id)).toMatchObject({ title: 'Slash' });
  });

  // Bug hunt 2026-12-21: the copy-dedupe key included updatedAt, which parseScript clamps to the
  // parse-time now for a future-dated script, so every import of the same file missed the key and
  // added another identical copy (with its versions).
  describe('future-dated scripts that get a fresh id are imported once', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const importAt = async (repos: Parameters<typeof importBackup>[0], text: string, at: number) => {
      const spy = jest.spyOn(Date, 'now').mockReturnValue(at);
      try {
        return await importBackup(repos, text, fresh());
      } finally {
        spy.mockRestore();
      }
    };

    it('when its id collides with a stored script whose text was edited', async () => {
      const { repos, a } = await seeded();
      const backup = await collectBackup(repos);
      const base = Date.now();
      const text = serializeBackup({ ...backup, scripts: backup.scripts.map((s) => (s.id === a.id ? { ...s, updatedAt: base + 3 * DAY } : s)) }, 1);
      await repos.scripts.update(a.id, { body: 'edited on this device after the backup' });

      const first = await importAt(repos, text, base);
      expect(first).toMatchObject({ scriptsAdded: 1, versionsAdded: 1 });
      const second = await importAt(repos, text, base + DAY);
      expect(second).toMatchObject({ scriptsAdded: 0, versionsAdded: 0 });
      expect((await repos.scripts.list()).filter((s) => s.title === 'Hook one')).toHaveLength(2);
    });

    it('when its id is not route-safe', async () => {
      const base = Date.now();
      const future = base + 3 * DAY;
      const text = JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: future,
        folders: [],
        scripts: [{ id: 'a/b', title: 'Slash', body: 'x', favorite: false, createdAt: 1, updatedAt: future, lastOpenedAt: null, folderId: null }],
        versions: [{ id: 'v 1', scriptId: 'a/b', body: 'older', source: 'manual', createdAt: 1 }],
      });
      const target = await setup('t');
      expect(await importAt(target, text, base)).toMatchObject({ scriptsAdded: 1, versionsAdded: 1 });
      expect(await importAt(target, text, base + DAY)).toMatchObject({ scriptsAdded: 0, versionsAdded: 0 });
      expect(await target.scripts.list()).toHaveLength(1);
    });
  });

  it('keeps the ids of an app-written backup (UUIDs) unchanged', async () => {
    const uuid = (n: number) => `0b7e5a1c-3f2d-4c8e-9a6b-${String(n).padStart(12, '0')}`;
    const source = await setup('');
    let n = 0;
    const uuidRepos = {
      scripts: new ScriptRepository({ db: source.db, now: () => 1000 + n, newId: () => uuid(++n) }),
      folders: new FolderRepository({ db: source.db, now: () => 1000 + n, newId: () => uuid(++n) }),
    };
    const folder = await uuidRepos.folders.create('Hooks');
    const s = await uuidRepos.scripts.create({ title: 'One', body: 'b', folderId: folder.id });
    await uuidRepos.scripts.addVersion(s.id, 'draft', 'manual');
    const data = await collectBackup(uuidRepos);

    const target = await setup('t');
    await importBackup(target, serializeBackup(data, 1), fresh());
    expect(await collectBackup(target)).toEqual(data);
  });

  // Bug hunt round 46: restore skipped the U+0000 strip that create/update/addVersion apply. expo-sqlite
  // on iOS binds text as a C string, so the restored script was cut at the NUL and, as the stored text
  // then never matched the file, every re-import of the same backup added another truncated copy.
  it('drops U+0000 from imported titles, bodies, versions and folder names, and a re-import adds nothing', async () => {
    const r = await setup('t');
    // Bind text the way iOS does: everything from the first NUL on is lost.
    const db = r.db;
    const iosDb = {
      ...db,
      runAsync: (sql: string, params: Parameters<typeof db.runAsync>[1]) =>
        db.runAsync(
          sql,
          params.map((p) => (typeof p === 'string' && p.includes('\u0000') ? p.slice(0, p.indexOf('\u0000')) : p)),
        ),
    };
    let n = 0;
    const deps = { db: iosDb, now: () => 5000 + ++n, newId: () => `t${n}` };
    const target = { scripts: new ScriptRepository(deps), folders: new FolderRepository(deps) };
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      folders: [{ id: 'f', name: 'Ho\u0000oks', createdAt: 1, sortOrder: 0 }],
      scripts: [{ id: 's', title: 'Ti\u0000tle', body: 'one\u0000 two\nthree', favorite: false, createdAt: 1, updatedAt: 2, lastOpenedAt: null, folderId: 'f' }],
      versions: [{ id: 'v', scriptId: 's', body: 'old\u0000 draft', source: 'manual', createdAt: 1 }],
    });

    expect(await importBackup(target, text, fresh())).toEqual({ scriptsAdded: 1, foldersAdded: 1, versionsAdded: 1, skippedScripts: 0 });
    const scripts = await target.scripts.list();
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatchObject({ id: 's', title: 'Title', body: 'one two\nthree', folderId: 'f' });
    expect((await target.scripts.listVersions('s')).map((v) => v.body)).toEqual(['old draft']);
    expect((await target.folders.list()).map((f) => f.name)).toEqual(['Hooks']);

    expect(await importBackup(target, text, fresh())).toEqual({ scriptsAdded: 0, foldersAdded: 0, versionsAdded: 0, skippedScripts: 1 });
    expect(await target.scripts.list()).toHaveLength(1);
  });

  // Bug hunt round 48: a folder name of only U+0000 was stored on iOS as '' (text is bound as a C
  // string), and every backup exported afterwards failed to restore as malformed.
  it('drops a stored folder named "" and restores its scripts unfiled', async () => {
    const target = await setup('t');
    const text = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      folders: [
        { id: 'blank', name: '', createdAt: 1, sortOrder: 0 },
        { id: 'f', name: 'Hooks', createdAt: 1, sortOrder: 1 },
      ],
      scripts: [
        { id: 's1', title: 'One', body: 'a', favorite: false, createdAt: 1, updatedAt: 2, lastOpenedAt: null, folderId: 'blank' },
        { id: 's2', title: 'Two', body: 'b', favorite: false, createdAt: 1, updatedAt: 2, lastOpenedAt: null, folderId: 'f' },
      ],
      versions: [],
    });

    expect(await importBackup(target, text, fresh())).toEqual({ scriptsAdded: 2, foldersAdded: 1, versionsAdded: 0, skippedScripts: 0 });
    expect((await target.folders.list()).map((f) => f.name)).toEqual(['Hooks']);
    const byId = Object.fromEntries((await target.scripts.list()).map((s) => [s.id, s.folderId]));
    expect(byId).toEqual({ s1: null, s2: 'f' });
  });

  it('writes nothing when the file is invalid', async () => {
    const { repos } = await seeded();
    const before = await collectBackup(repos);
    await expect(importBackup(repos, '{"format":"promptly.scripts-backup","version":1,"folders":[],"scripts":[{}],"versions":[]}', fresh())).rejects.toMatchObject({
      code: 'malformed',
    });
    expect(await collectBackup(repos)).toEqual(before);
  });
});

describe('import count and the version cap', () => {
  it('reports only the versions that were kept', async () => {
    const source = await setup('a');
    const a = await source.scripts.create({ title: 'Long history', body: 'current' });
    const data = await collectBackup(source);
    const extra = 7;
    data.versions = Array.from({ length: MAX_STORED_VERSIONS + extra }, (_, i) => ({
      id: `v${i}`,
      scriptId: a.id,
      body: `draft ${i}`,
      source: 'manual' as const,
      createdAt: 1000 + i,
    }));
    const target = await transactional('b');
    const result = await importBackup(target, serializeBackup(data, 5000), fresh());
    const kept = (await target.scripts.exportAll()).versions.length;
    expect(kept).toBe(MAX_STORED_VERSIONS);
    expect(result.versionsAdded).toBe(kept);
  });
});
