/**
 * @jest-environment node
 *
 * The files that the B56 Maestro flows import through the Android file picker
 * (.maestro/fixtures/b56-*, pushed by .github/scripts/android-e2e-extra.sh) must import the way the
 * flows expect: the .txt and .md bodies contain the asserted words (Markdown marks dropped), and the
 * backup adds one script the first time and nothing the second time.
 */
import * as fs from 'fs';
import * as path from 'path';

import { importTextFile } from '../features/scripts/textImport';
import { importBackup, parseBackup } from '../storage/backup';
import { migrate } from '../storage/migrations';
import { FolderRepository, ScriptRepository } from '../storage/repositories';
import { createTestDb } from '../storage/__tests__/nodeSqlite';

const FIXTURES = path.resolve(__dirname, '../../.maestro/fixtures');
const read = (name: string) => fs.readFileSync(path.join(FIXTURES, name));

describe('B56 Maestro fixtures', () => {
  it('the .txt fixture imports with the text the flow asserts', () => {
    const r = importTextFile(new Uint8Array(read('b56-script.txt')), 'b56-script.txt');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).toMatch(/Plain text import line from a \.txt file/);
  });

  it('the .md fixture imports without Markdown marks', () => {
    const r = importTextFile(new Uint8Array(read('b56-script.md')), 'b56-script.md');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body).toMatch(/came from a Markdown file/);
    expect(r.body).not.toMatch(/\*\*bold\*\*/);
    expect(r.body).not.toMatch(/^#/m);
  });

  it('the backup fixture adds one script, and nothing when imported again', async () => {
    const text = read('b56-backup.json').toString('utf8');
    expect(parseBackup(text).scripts.map((s) => s.title)).toEqual(['B56 Backup Script']);

    const db = createTestDb();
    await migrate(db);
    let t = 1000;
    let n = 0;
    const deps = { db, now: () => (t += 10), newId: () => `id${++n}` };
    const repos = { scripts: new ScriptRepository(deps), folders: new FolderRepository(deps) };
    let m = 0;
    const newId = () => `new${++m}`;

    // The alert texts the flow matches: privacy.importDone with scripts 1 / folders 0, then privacy.importNothing.
    expect(await importBackup(repos, text, newId)).toMatchObject({ scriptsAdded: 1, foldersAdded: 0 });
    expect(await importBackup(repos, text, newId)).toMatchObject({ scriptsAdded: 0, foldersAdded: 0 });
    expect((await repos.scripts.list()).filter((s) => s.title === 'B56 Backup Script')).toHaveLength(1);
  });
});
