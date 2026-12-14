/**
 * @jest-environment node
 */
/* B98: folder names are unique, ignoring letter case and spacing. */
import { FolderNameTakenError } from '../repositories';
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
});
