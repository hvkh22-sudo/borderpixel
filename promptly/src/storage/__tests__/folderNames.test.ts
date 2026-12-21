/**
 * @jest-environment node
 */
/* B98: folder names are unique, ignoring letter case and spacing. */
import { BACKUP_FORMAT, importBackup } from '../backup';
import { FolderNameTakenError, folderNameKey } from '../repositories';
import { createRepos } from '../../app/__tests__/testUtils';

let repos: Awaited<ReturnType<typeof createRepos>>;
beforeEach(async () => {
  repos = await createRepos();
});

describe('folder names', () => {
  it('create refuses a name already used in another letter case', async () => {
    await repos.folders.create('Drafts');
    await expect(repos.folders.create('  DRAFTS ')).rejects.toBeInstanceOf(FolderNameTakenError);
    expect((await repos.folders.list()).map((f) => f.name)).toEqual(['Drafts']);
  });

  it('non-ASCII names compare without case too', async () => {
    await repos.folders.create('Été');
    await expect(repos.folders.create('été')).rejects.toBeInstanceOf(FolderNameTakenError);
    await repos.folders.create('שיווק');
    await expect(repos.folders.create('שיווק')).rejects.toBeInstanceOf(FolderNameTakenError);
  });

  it('rename refuses another folder’s name but allows a new case of its own', async () => {
    const a = await repos.folders.create('Ads');
    await repos.folders.create('Hooks');
    await expect(repos.folders.rename(a.id, 'hooks')).rejects.toBeInstanceOf(FolderNameTakenError);
    await repos.folders.rename(a.id, 'ADS');
    expect((await repos.folders.get(a.id))?.name).toBe('ADS');
  });

  it('Turkish dotted and dotless I compare as the same name', async () => {
    // 'İ' (U+0130) lowercases to 'i' + U+0307, and dotless 'ı' has no uppercase partner in 'i'.
    await repos.folders.create('İstanbul');
    await expect(repos.folders.create('istanbul')).rejects.toBeInstanceOf(FolderNameTakenError);
    await repos.folders.create('IŞIK');
    await expect(repos.folders.create('ışık')).rejects.toBeInstanceOf(FolderNameTakenError);
    expect((await repos.folders.list()).map((f) => f.name)).toEqual(['İstanbul', 'IŞIK']);
  });

  it('composed and decomposed accents are the same name, but accents still count', async () => {
    const nfc = 'Caf\u00e9';
    const nfd = 'Cafe\u0301';
    await repos.folders.create(nfd);
    // Stored composed, so look-alike names are stored identically.
    expect((await repos.folders.list()).map((f) => f.name)).toEqual([nfc]);
    await expect(repos.folders.create(nfc)).rejects.toBeInstanceOf(FolderNameTakenError);
    await repos.folders.create('Cafe');
    expect(folderNameKey('Cafe')).not.toBe(folderNameKey(nfc));
    expect((await repos.folders.list()).map((f) => f.name)).toEqual([nfc, 'Cafe']);
  });

  it('rename stores the composed form and checks it against other folders', async () => {
    const a = await repos.folders.create('Ads');
    await repos.folders.create('Caf\u00e9');
    await expect(repos.folders.rename(a.id, 'cafe\u0301')).rejects.toBeInstanceOf(FolderNameTakenError);
    await repos.folders.rename(a.id, 'Re\u0301sume\u0301');
    expect((await repos.folders.get(a.id))?.name).toBe('R\u00e9sum\u00e9');
  });

  it('a backup folder with a decomposed name merges into the existing composed folder', async () => {
    const existing = await repos.folders.create('Caf\u00e9');
    const file = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 1,
      folders: [
        { id: 'bf1', name: 'cafe\u0301', createdAt: 1, sortOrder: 0 },
        { id: 'bf2', name: 'Ünter', createdAt: 1, sortOrder: 1 },
      ],
      scripts: [{ id: 'bs1', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'bf1' }],
      versions: [],
    });
    let n = 0;
    const result = await importBackup(repos, file.replace('Ünter', 'U\u0308nter'), () => `new${++n}`);
    expect(result).toMatchObject({ foldersAdded: 1, scriptsAdded: 1 });
    const folders = await repos.folders.list();
    expect(folders.map((f) => f.name)).toEqual(['Caf\u00e9', '\u00dcnter']);
    expect((await repos.scripts.get('bs1'))?.folderId).toBe(existing.id);
  });
});
