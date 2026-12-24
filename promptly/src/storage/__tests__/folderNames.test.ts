/**
 * @jest-environment node
 */
/* B98: folder names are unique, ignoring letter case, spacing and invisible format characters. */
import { BACKUP_FORMAT, importBackup } from '../backup';
import { FolderNameTakenError, folderNameKey, normalizeFolderName } from '../repositories';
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

  it('a removed invisible character between a letter and its accent still gives the composed name', () => {
    for (const hidden of ['\uFE0F', '\u200B', '\u034F', '\u00AD']) {
      const name = normalizeFolderName(`Caf e${hidden}\u0301`.replace(' ', ''));
      expect(name).toBe('Caf\u00E9');
      expect(normalizeFolderName(name)).toBe(name);
      expect(folderNameKey(`Cafe${hidden}\u0301`)).toBe(folderNameKey('Caf\u00E9'));
    }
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
  describe('invisible format characters do not count', () => {
    // Zero-width space, soft hyphen, word joiner, BOM, LTR/RTL marks and bidi embeddings render as nothing.
    // So do the other default-ignorable characters: Arabic letter mark, combining grapheme joiner, Hangul fillers,
    // Khmer inherent vowels, Mongolian selectors outside Mongolian text, invisible math operators, deprecated
    // format controls, shorthand and musical format controls, and the language tag.
    const invisibles = [
      '\u200B', '\u00AD', '\u2060', '\uFEFF', '\u200E', '\u200F', '\u202A', '\u202B', '\u202C', '\u202D', '\u202E',
      '\u061C', '\u034F', '\u115F', '\u1160', '\u17B4', '\u17B5', '\u180B', '\u180C', '\u180D', '\u180E', '\u180F',
      '\u2061', '\u2062', '\u2063', '\u2064', '\u206A', '\u206B', '\u206C', '\u206D', '\u206E', '\u206F',
      '\u3164', '\uFFA0', '\u{1BCA0}', '\u{1D173}', '\u{E0001}',
    ];

    it.each(invisibles.map((c) => [c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0'), c]))(
      'a name with U+%s next to an existing one is a duplicate',
      async (_hex, c) => {
        await repos.folders.create('Ideas');
        await expect(repos.folders.create(`Ideas${c}`)).rejects.toBeInstanceOf(FolderNameTakenError);
        await expect(repos.folders.create(`${c}Id${c}eas`)).rejects.toBeInstanceOf(FolderNameTakenError);
        expect(folderNameKey(`Ideas${c}`)).toBe(folderNameKey('Ideas'));
      },
    );

    it('a stray joiner at either end of the name is a duplicate too', async () => {
      await repos.folders.create('Ideas');
      await expect(repos.folders.create('Ideas\u200D')).rejects.toBeInstanceOf(FolderNameTakenError);
      await expect(repos.folders.create('\u200CIdeas')).rejects.toBeInstanceOf(FolderNameTakenError);
    });

    it('a name of only invisible characters is empty and is not created', async () => {
      expect(normalizeFolderName('\u200B')).toBe('');
      expect(normalizeFolderName(` ${invisibles.join('')}\u200C\u200D `)).toBe('');
      await expect(repos.folders.create('\u200B')).rejects.toThrow('Folder name is empty');
      await expect(repos.folders.create('\u200B \u200D\uFEFF')).rejects.toThrow('Folder name is empty');
      expect(await repos.folders.list()).toEqual([]);
    });

    it('stores the name without them, and rename to only invisible characters keeps the old name', async () => {
      const f = await repos.folders.create('\u200BMy\u00AD \u2060Ideas\uFEFF');
      expect(f.name).toBe('My Ideas');
      expect((await repos.folders.list()).map((x) => x.name)).toEqual(['My Ideas']);
      await repos.folders.rename(f.id, '\u200B\u200E');
      expect((await repos.folders.get(f.id))?.name).toBe('My Ideas');
    });

    it('keeps joiners inside a name, where they change what is shown', () => {
      // Family emoji (ZWJ sequence) and Persian half-space (ZWNJ) render differently without them.
      const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
      const persian = '\u0645\u06CC\u200C\u062E\u0648\u0627\u0645';
      expect(normalizeFolderName(family)).toBe(family);
      expect(normalizeFolderName(persian)).toBe(persian);
    });

    it('keeps emoji sequences whole: ZWJ, skin tone, flag, keycap, tag sequence and variation selector', async () => {
      const names = [
        '\u{1F468}\u200D\u{1F4BB} Code',
        '\u{1F44B}\u{1F3FD} Hi',
        '\u{1F1EE}\u{1F1F1} Trip',
        '1\uFE0F\u20E3 First',
        // Flag of England: black flag + tag letters 'gbeng' + cancel tag.
        '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} Pub',
        '\u2764\uFE0F Love',
      ];
      for (const n of names) expect(normalizeFolderName(n)).toBe(n);
      for (const n of names) await repos.folders.create(n);
      expect((await repos.folders.list()).map((f) => f.name)).toEqual(names);
    });

    it('keeps Mongolian variation selectors after a Mongolian letter, where they pick the letter form', () => {
      const mongolian = '\u182D\u180B\u1820\u180E\u1821';
      expect(normalizeFolderName(mongolian)).toBe(mongolian);
    });

    it('a backup folder whose name is blank after normalization is dropped and its scripts come back unfiled', async () => {
      const file = JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: 1,
        folders: [{ id: 'bf1', name: '\u3164\u061C\u115F', createdAt: 1, sortOrder: 0 }],
        scripts: [{ id: 'bs1', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'bf1' }],
        versions: [],
      });
      const result = await importBackup(repos, file, () => 'new1');
      expect(result).toMatchObject({ foldersAdded: 0, scriptsAdded: 1 });
      expect(await repos.folders.list()).toEqual([]);
      expect((await repos.scripts.get('bs1'))?.folderId).toBeNull();
    });

    it('a backup folder named with a zero-width space merges into the existing folder', async () => {
      const existing = await repos.folders.create('Ideas');
      const file = JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: 1,
        folders: [{ id: 'bf1', name: 'Ideas\u200B', createdAt: 1, sortOrder: 0 }],
        scripts: [{ id: 'bs1', title: 't', body: 'b', favorite: false, createdAt: 1, updatedAt: 1, lastOpenedAt: null, folderId: 'bf1' }],
        versions: [],
      });
      const result = await importBackup(repos, file, () => 'new1');
      expect(result).toMatchObject({ foldersAdded: 0, scriptsAdded: 1 });
      expect((await repos.folders.list()).map((f) => f.name)).toEqual(['Ideas']);
      expect((await repos.scripts.get('bs1'))?.folderId).toBe(existing.id);
    });
  });

  describe('stray tag characters and variation selectors do not count', () => {
    // Neither renders anything outside an emoji sequence.
    const strays = [
      '\u{E0020}', '\u{E0041}', '\u{E0067}', '\u{E007F}',
      '\uFE00', '\uFE0E', '\uFE0F', '\u{E0100}', '\u{E01EF}',
    ];

    it.each(strays.map((c) => [c.codePointAt(0)!.toString(16).toUpperCase(), c]))(
      'a name with a stray U+%s is a duplicate and is stored without it',
      async (_hex, c) => {
        expect(normalizeFolderName(`Id${c}eas${c}`)).toBe('Ideas');
        expect(folderNameKey(`Ideas${c}`)).toBe(folderNameKey('Ideas'));
        await repos.folders.create('Ideas');
        await expect(repos.folders.create(`Ideas${c}`)).rejects.toBeInstanceOf(FolderNameTakenError);
      },
    );

    it('drops them after a digit that is not a keycap, an unfinished flag tag and a repeated selector', () => {
      expect(normalizeFolderName('Take 1\uFE0F')).toBe('Take 1');
      expect(normalizeFolderName('\u{1F3F4}\u{E0067}\u{E0062} Pub')).toBe('\u{1F3F4} Pub');
      expect(normalizeFolderName('\u2764\uFE0F\uFE0F Love')).toBe('\u2764\uFE0F Love');
      expect(normalizeFolderName('Ideas\u200D\uFE0F')).toBe('Ideas');
      expect(normalizeFolderName('\uFE0F\u{E0041}')).toBe('');
    });

    it('keeps Scotland and Wales flags, keycaps and symbol selectors', () => {
      const flag = (tag: string) => `\u{1F3F4}${[...tag].map((l) => String.fromCodePoint(0xe0000 + l.charCodeAt(0))).join('')}\u{E007F}`;
      for (const n of [flag('gbsct'), flag('gbwls'), '#\uFE0F\u20E3 *\uFE0F\u20E3', '\u00A9\uFE0F \u2602\uFE0E', '\u2764\uFE0F\u200D\u{1F525}']) {
        expect(normalizeFolderName(n)).toBe(n);
      }
    });

    it('keeps an ideograph variant in the stored name, but it is not a different name', () => {
      const variant = '\u845B\u{E0100}';
      expect(normalizeFolderName(variant)).toBe(variant);
      expect(folderNameKey(variant)).toBe(folderNameKey('\u845B'));
    });

    it('a cap that cuts an emoji sequence leaves a name that normalizes to itself', () => {
      const cut = normalizeFolderName(`${'a'.repeat(34)}\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}`);
      expect(normalizeFolderName(cut)).toBe(cut);
      expect(cut).toBe(`${'a'.repeat(34)}\u{1F3F4}`);
    });
  });
});
