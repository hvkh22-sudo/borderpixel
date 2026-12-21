/**
 * @jest-environment node
 */
/*
 * Search folding and folder-name keys must not depend on the device locale. On a Turkish or
 * Azerbaijani device the default toLocaleLowerCase() turns 'I' into dotless 'ı', so 'insta'
 * missed 'Instagram' and 'ideas' was allowed next to 'Ideas'.
 */
import { planMerge } from '../backup';
import { FolderNameTakenError, folderNameKey, foldForSearch } from '../repositories';
import { createRepos } from '../../app/__tests__/testUtils';

let spy: jest.SpyInstance | undefined;

/** Makes the default toLocaleLowerCase() behave like the Turkish locale. */
function useTurkishDefaultLocale() {
  spy = jest.spyOn(String.prototype, 'toLocaleLowerCase').mockImplementation(function (this: string) {
    return String(this).replace(/I/g, '\u0131').replace(/\u0130/g, 'i').toLowerCase();
  });
}

afterEach(() => {
  spy?.mockRestore();
  spy = undefined;
});

describe('locale-independent search and folder keys', () => {
  it('search folds I to i whatever the default locale', async () => {
    useTurkishDefaultLocale();
    const repos = await createRepos();
    const a = await repos.scripts.create({ title: 'Instagram hooks', body: 'Body' });
    const b = await repos.scripts.create({ title: 'İstanbul trip', body: 'Body' });
    expect((await repos.scripts.list({ query: 'insta' })).map((s) => s.id)).toEqual([a.id]);
    expect((await repos.scripts.list({ query: 'istanbul' })).map((s) => s.id)).toEqual([b.id]);
  });

  it('dotless ı in a query matches i and I', async () => {
    useTurkishDefaultLocale();
    const repos = await createRepos();
    const a = await repos.scripts.create({ title: 'Instagram hooks', body: 'Body' });
    expect((await repos.scripts.list({ query: 'ınsta' })).map((s) => s.id)).toEqual([a.id]);
    expect((await repos.scripts.list({ query: 'hooks' })).map((s) => s.id)).toEqual([a.id]);
    expect(foldForSearch('ıI')).toBe('ii');
  });

  it('folder names differing only in I/i case are refused', async () => {
    useTurkishDefaultLocale();
    const repos = await createRepos();
    await repos.folders.create('Ideas');
    await expect(repos.folders.create('ideas')).rejects.toBeInstanceOf(FolderNameTakenError);
    expect(folderNameKey('Ideas')).toBe(folderNameKey('ideas'));
  });

  it('import merges a folder named in another I/i case', () => {
    useTurkishDefaultLocale();
    const plan = planMerge(
      { folders: [{ id: 'f1', name: 'Ideas', createdAt: 1, sortOrder: 0 }], scripts: new Map(), versionIds: new Set<string>() },
      {
        folders: [{ id: 'x', name: 'ideas', createdAt: 1, sortOrder: 0 }],
        scripts: [{ id: 's1', title: 'a', body: '', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'x' }],
        versions: [],
      },
      () => 'new1',
    );
    expect(plan.folders).toEqual([]);
    expect(plan.scripts.map((s) => s.folderId)).toEqual(['f1']);
  });
});
