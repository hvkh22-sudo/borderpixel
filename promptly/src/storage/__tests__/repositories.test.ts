/**
 * @jest-environment node
 */
import { migrate, MIGRATIONS } from '../migrations';
import {
  FolderRepository,
  KeyValueStore,
  RecordingRepository,
  ScriptRepository,
  TAKE_NOTE_MAX,
  deriveTitle,
  normalizeFolderName,
  normalizeTakeNote,
  sliceUnits,
  toUsageCount,
} from '../repositories';
import { createTestDb } from './nodeSqlite';
import { diagnosticsLog } from '../../services/diagnosticsLog';

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.reject(new Error('no app db in this test')) }));

async function setup() {
  const db = createTestDb();
  await migrate(db);
  let t = 1000;
  let n = 0;
  const deps = { db, now: () => (t += 10), newId: () => `id${++n}` };
  return { db, scripts: new ScriptRepository(deps), folders: new FolderRepository(deps), recordings: new RecordingRepository(deps), kv: new KeyValueStore(db) };
}

describe('migrations', () => {
  it('migrates to the latest version and is idempotent', async () => {
    const db = createTestDb();
    expect(await migrate(db)).toBe(MIGRATIONS.length);
    expect(await migrate(db)).toBe(MIGRATIONS.length);
  });

  it('adds folders to a database created before folders existed, keeping scripts', async () => {
    const db = createTestDb();
    // Apply only the shipped pre-folder migrations, then add a script the old way.
    for (const [i, sql] of MIGRATIONS.slice(0, 2).entries()) {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${i + 1}`);
    }
    await db.runAsync('INSERT INTO scripts (id, title, body, favorite, created_at, updated_at) VALUES (?, ?, ?, 0, 1, 1)', ['old', 'Old', 'kept']);
    expect(await migrate(db)).toBe(MIGRATIONS.length);
    const scripts = new ScriptRepository({ db, now: () => 5, newId: () => 'x' });
    expect(await scripts.get('old')).toMatchObject({ title: 'Old', body: 'kept', folderId: null });
  });
});

describe('upgrades from every shipped schema version', () => {
  // A user can update from any earlier release: data written under each old schema must survive.
  async function atVersion(v: number) {
    const db = createTestDb();
    for (const [i, sql] of MIGRATIONS.slice(0, v).entries()) {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${i + 1}`);
    }
    return db;
  }

  for (let v = 1; v < MIGRATIONS.length; v++) {
    it(`keeps scripts, takes with captions and settings from version ${v}`, async () => {
      const db = await atVersion(v);
      const cues = JSON.stringify([{ id: 'c1', startMs: 0, endMs: 900, text: 'שלום world' }]);
      await db.runAsync('INSERT INTO scripts (id, title, body, favorite, created_at, updated_at) VALUES (?, ?, ?, 1, 1, 2)', ['s1', 'Old', 'body ✓']);
      await db.runAsync(
        `INSERT INTO recordings (id, script_id, file_name, duration_ms, width, height, created_at, captions_json, caption_style, saved_to_library, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['r1', 's1', 'take_1.mp4', 12_000, 1080, 1920, 3, cues, null, 1, 'recovered'],
      );
      await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?)', ['settings.v1', JSON.stringify({ onboardingDone: true })]);

      expect(await migrate(db)).toBe(MIGRATIONS.length);

      const deps = { db, now: () => 5, newId: () => 'x' };
      expect(await new ScriptRepository(deps).get('s1')).toMatchObject({ title: 'Old', body: 'body ✓', favorite: true, folderId: null });
      expect(await new RecordingRepository(deps).get('r1')).toMatchObject({
        fileName: 'take_1.mp4',
        durationMs: 12_000,
        cues: [{ id: 'c1', startMs: 0, endMs: 900, text: 'שלום world' }],
        captionPosition: 'lower',
        savedToLibrary: true,
        status: 'recovered',
        audioMissing: false,
      });
      expect(await new KeyValueStore(db).get('settings.v1', {})).toEqual({ onboardingDone: true });
    });
  }

  it('rolls a failed upgrade step back and retries it on the next launch', async () => {
    const db = await atVersion(1);
    await db.runAsync('INSERT INTO scripts (id, title, body, favorite, created_at, updated_at) VALUES (?, ?, ?, 0, 1, 1)', ['s1', 'Kept', 'b']);
    let failOnce = true;
    const flaky = {
      ...db,
      execAsync: async (sql: string) => {
        if (failOnce && sql === MIGRATIONS[2]) {
          failOnce = false;
          throw new Error('disk full');
        }
        return db.execAsync(sql);
      },
    };
    await expect(migrate(flaky)).rejects.toThrow('disk full');
    expect((await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []))?.user_version).toBe(2);
    expect(await migrate(flaky)).toBe(MIGRATIONS.length);
    expect(await new ScriptRepository({ db, now: () => 5, newId: () => 'x' }).get('s1')).toMatchObject({ title: 'Kept' });
  });
});

describe('ScriptRepository', () => {
  it('creates, updates, searches and sorts', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 'Morning routine', body: 'Wake up early' });
    const b = await scripts.create({ title: 'Camera tips', body: 'Use 100% natural light_' });
    await scripts.update(a.id, { body: 'Wake up early and stretch', favorite: true });

    expect((await scripts.list()).map((s) => s.id)).toEqual([a.id, b.id]);
    expect((await scripts.list({ query: 'stretch' })).map((s) => s.id)).toEqual([a.id]);
    // LIKE wildcards in user input are literal.
    expect((await scripts.list({ query: '100%' })).map((s) => s.id)).toEqual([b.id]);
    expect((await scripts.list({ query: 'light_' })).map((s) => s.id)).toEqual([b.id]);
    expect((await scripts.list({ favoritesOnly: true })).map((s) => s.id)).toEqual([a.id]);
    expect((await scripts.list({ sort: 'title' })).map((s) => s.title)).toEqual(['Camera tips', 'Morning routine']);
  });

  // expo-sqlite on iOS binds text as a C string (length -1), so a U+0000 cut the stored script there.
  it('drops U+0000 from titles and bodies on create and update, so nothing after it is lost on iOS', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 'a\u0000b', body: 'a\u0000b' });
    expect(a).toMatchObject({ title: 'ab', body: 'ab' });
    expect(await scripts.get(a.id)).toMatchObject({ title: 'ab', body: 'ab' });
    await scripts.update(a.id, { title: 'c\u0000d', body: 'one\u0000 two\u0000\u0000\nthree' });
    expect(await scripts.get(a.id)).toMatchObject({ title: 'cd', body: 'one two\nthree' });
  });

  it('drops U+0000 from version snapshots too', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 't', body: 'before' });
    const v = await scripts.addVersion(a.id, 'one\u0000two', 'ai');
    expect(v.body).toBe('onetwo');
    // A second snapshot of the same text (with or without the NUL) is the same version.
    const again = await scripts.addVersion(a.id, 'onetwo', 'ai');
    expect(again.id).toBe(v.id);
  });

  it('a duplicate of a favorite is a favorite, so it shows in the Favorites filter', async () => {
    const { scripts } = await setup();
    const fav = await scripts.create({ title: 'Starred', body: 'body' });
    await scripts.update(fav.id, { favorite: true });
    const plain = await scripts.create({ title: 'Plain', body: 'body' });
    const favCopy = await scripts.duplicate(fav.id, '(copy)');
    const plainCopy = await scripts.duplicate(plain.id, '(copy)');
    expect(favCopy?.favorite).toBe(true);
    expect((await scripts.get(favCopy!.id))?.favorite).toBe(true);
    expect(plainCopy?.favorite).toBe(false);
    expect((await scripts.get(plainCopy!.id))?.favorite).toBe(false);
    expect((await scripts.list({ favoritesOnly: true })).map((s) => s.id).sort()).toEqual([fav.id, favCopy!.id].sort());
  });

  it('duplicates, soft-deletes, restores and purges', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 'Hook ideas', body: 'body' });
    const copy = await scripts.duplicate(a.id, '(copy)');
    expect(copy?.title).toBe('Hook ideas (copy)');
    await scripts.remove(a.id);
    expect(await scripts.get(a.id)).toBeNull();
    await scripts.restore(a.id);
    expect(await scripts.get(a.id)).not.toBeNull();
    await scripts.remove(a.id);
    expect(await scripts.purgeDeleted(Number.MAX_SAFE_INTEGER)).toBe(1);
    expect((await scripts.list()).length).toBe(1);
  });

  it('keeps a bounded version history', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 't', body: 'v0' });
    for (let i = 0; i < 35; i++) await scripts.addVersion(a.id, `v${i}`, 'improve');
    const versions = await scripts.listVersions(a.id);
    expect(versions).toHaveLength(30);
    expect(versions[0]!.body).toBe('v34');
  });

  it('does not store a version identical to the newest one, so repeats never push out older versions', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 't', body: 'same' });
    const first = await scripts.addVersion(a.id, 'same', 'improve');
    const again = await scripts.addVersion(a.id, 'same', 'before_restore');
    // Callers still get the stored row back.
    expect(again).toEqual(first);
    expect((await scripts.listVersions(a.id)).map((v) => [v.body, v.source])).toEqual([['same', 'improve']]);
    // Only the newest row is compared: going back to earlier text is still history.
    await scripts.addVersion(a.id, 'other', 'improve');
    await scripts.addVersion(a.id, 'same', 'before_ai');
    expect((await scripts.listVersions(a.id)).map((v) => v.body)).toEqual(['same', 'other', 'same']);
    // Versions of another script are not compared.
    const b = await scripts.create({ title: 'u', body: 'same' });
    await scripts.addVersion(b.id, 'same', 'before_ai');
    expect(await scripts.listVersions(b.id)).toHaveLength(1);
  });

  it('keeps the oldest version restorable when the history cap prunes', async () => {
    const { scripts } = await setup();
    const a = await scripts.create({ title: 't', body: 'original' });
    // 16 AI applies, each writing a before_ai row and the applied draft (user edits in between).
    for (let i = 0; i < 16; i++) {
      await scripts.addVersion(a.id, i === 0 ? 'original' : `edited${i}`, 'before_ai');
      await scripts.addVersion(a.id, `draft${i}`, 'improve');
    }
    const versions = await scripts.listVersions(a.id);
    expect(versions).toHaveLength(30);
    expect(versions[0]!.body).toBe('draft15');
    expect(versions[versions.length - 1]).toMatchObject({ body: 'original', source: 'before_ai' });
    // The newest 29 follow the pinned original.
    expect(versions[versions.length - 2]!.body).toBe('draft1');
  });

  it('keeps versions in write order when the clock goes back', async () => {
    const db = createTestDb();
    await migrate(db);
    let t = 5_000_000_000_000; // clock far ahead while the history was written
    let n = 0;
    const scripts = new ScriptRepository({ db, now: () => (t += 10), newId: () => `id${++n}` });
    const a = await scripts.create({ title: 't', body: 'original' });
    for (let i = 0; i < 30; i++) await scripts.addVersion(a.id, i === 0 ? 'original' : `v${i}`, 'improve');
    // The clock is corrected back to the real time.
    t = 1_700_000_000_000;
    await scripts.addVersion(a.id, 'after1', 'improve');
    await scripts.addVersion(a.id, 'after2', 'improve');
    const versions = await scripts.listVersions(a.id);
    expect(versions).toHaveLength(30);
    expect(versions.slice(0, 2).map((v) => v.body)).toEqual(['after2', 'after1']);
    expect(versions[versions.length - 1]!.body).toBe('original');
  });

  it('derives titles from the first non-empty line', () => {
    expect(deriveTitle('\n\n  Hello world  \nmore', 'Untitled')).toBe('Hello world');
    expect(deriveTitle('', 'Untitled')).toBe('Untitled');
    expect(deriveTitle('x'.repeat(80), 'U').length).toBe(48);
  });

  it('derives the same titles from long bodies, blank-only lines and other line endings', () => {
    const tail = '\n' + 'More lines of the script follow here.\n'.repeat(20000);
    expect(deriveTitle(`Opening line${tail}`, 'Untitled')).toBe('Opening line');
    expect(deriveTitle(`\n \t\n\u00A0\n  Second  ${tail}`, 'Untitled')).toBe('Second');
    expect(deriveTitle(`${'y'.repeat(60)}${tail}`, 'U')).toBe(`${'y'.repeat(47)}…`);
    expect(deriveTitle('\n   \n\t\n', 'Untitled')).toBe('Untitled');
    expect(deriveTitle('only line', 'Untitled')).toBe('only line');
    expect(deriveTitle('\n\nlast line', 'Untitled')).toBe('last line');
    // Only \n splits lines: a \r stays inside the line and is trimmed as whitespace.
    expect(deriveTitle('  Windows line\r\nsecond', 'Untitled')).toBe('Windows line');
    expect(deriveTitle('\r\n\r\nAfter blanks\r\n', 'Untitled')).toBe('After blanks');
    expect(deriveTitle('Hello\u2028world\nnext', 'Untitled')).toBe('Hello\u2028world');
  });

  it('never cuts an emoji in half when shortening a title, folder name or take note', () => {
    // A lone surrogate becomes U+FFFD in SQLite, so the stored title would stop matching deriveTitle.
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const fire = '\u{1F525}'.repeat(30); // 60 code units: unit 47 is the first half of an emoji
    const title = deriveTitle(fire, 'U');
    expect(title).not.toMatch(lone);
    expect(title).toBe(`${'\u{1F525}'.repeat(23)}…`);
    expect(normalizeFolderName(`a${'\u{1F525}'.repeat(30)}`)).not.toMatch(lone);
    expect(normalizeFolderName(`a${'\u{1F525}'.repeat(30)}`)).toBe(`a${'\u{1F525}'.repeat(19)}`);
    expect(normalizeTakeNote(`a${'\u{1F525}'.repeat(200)}`)).not.toMatch(lone);
    expect(sliceUnits('ab', 5)).toBe('ab');
    expect(sliceUnits('a\u{1F525}', 2)).toBe('a');
    expect(sliceUnits('a\u{1F525}', 3)).toBe('a\u{1F525}');
  });

  // Bug hunt: the title was cut at unit 47 with only a surrogate guard, so a flag, a ZWJ sequence or a
  // skin-tone modifier straddling the cut was split into a different (or broken) emoji.
  it('never cuts a flag, a ZWJ sequence or a skin-tone emoji apart when shortening a title', () => {
    const tail = ' and the rest of the opening line';
    // 🇯🇵 is two regional indicators (units 45-48): the cut at 47 fell between them.
    const flag = deriveTitle(`${'a'.repeat(45)}\u{1F1EF}\u{1F1F5}${tail}`, 'U');
    expect(flag).toBe(`${'a'.repeat(45)}…`);
    // 👨‍👩‍👧 (units 42-49): the cut at 47 kept "👨‍👩", a different family.
    const family = deriveTitle(`${'a'.repeat(42)}\u{1F468}\u200D\u{1F469}\u200D\u{1F467}${tail}`, 'U');
    expect(family).toBe(`${'a'.repeat(42)}…`);
    // 👋🏽 (units 45-48): the cut at 47 dropped the skin tone, leaving a default-colored hand.
    const wave = deriveTitle(`${'a'.repeat(45)}\u{1F44B}\u{1F3FD}${tail}`, 'U');
    expect(wave).toBe(`${'a'.repeat(45)}…`);
    // A sequence that ends exactly at the cut is kept whole.
    expect(deriveTitle(`${'a'.repeat(43)}\u{1F44B}\u{1F3FD}${tail}`, 'U')).toBe(`${'a'.repeat(43)}\u{1F44B}\u{1F3FD}…`);
    for (const t of [flag, family, wave]) expect(t).not.toMatch(/[\u200D\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}]…$/u);
  });
});

describe('FolderRepository', () => {
  it('creates, renames and lists folders with live script counts', async () => {
    const { scripts, folders } = await setup();
    const hooks = await folders.create('  Hooks  ');
    const ads = await folders.create('Ads');
    expect(hooks.name).toBe('Hooks');
    expect(ads.sortOrder).toBe(hooks.sortOrder + 1);
    await expect(folders.create('   ')).rejects.toThrow();

    const a = await scripts.create({ title: 'a', body: '' });
    await scripts.create({ title: 'b', body: '', folderId: hooks.id });
    await scripts.moveToFolder(a.id, hooks.id);
    const gone = await scripts.create({ title: 'gone', body: '', folderId: hooks.id });
    await scripts.remove(gone.id);

    await folders.rename(ads.id, 'Sponsored');
    await folders.rename(ads.id, '   '); // ignored
    expect((await folders.listWithCounts()).map((f) => [f.name, f.scriptCount])).toEqual([
      ['Hooks', 2],
      ['Sponsored', 0],
    ]);
  });

  it('searches ignoring case, accents and Hebrew niqqud, and sorts titles across scripts', async () => {
    const { scripts } = await setup();
    const fr = await scripts.create({ title: 'Écrire vite', body: '' });
    const he = await scripts.create({ title: 'שָׁלוֹם לכולם', body: '' });
    const ru = await scripts.create({ title: 'Привет', body: '' });
    expect((await scripts.list({ query: 'écrire' })).map((s) => s.id)).toEqual([fr.id]);
    expect((await scripts.list({ query: 'ECRIRE' })).map((s) => s.id)).toEqual([fr.id]);
    expect((await scripts.list({ query: 'שלום' })).map((s) => s.id)).toEqual([he.id]);
    expect((await scripts.list({ query: 'привет' })).map((s) => s.id)).toEqual([ru.id]);
    // Arabic tatweel (kashida) and invisible format characters do not hide a match.
    const ar = await scripts.create({ title: 'كـتـاب', body: 'how to pro\u00ADgram' });
    expect((await scripts.list({ query: 'كتاب' })).map((s) => s.id)).toEqual([ar.id]);
    expect((await scripts.list({ query: 'program' })).map((s) => s.id)).toEqual([ar.id]);
    const titles = (await scripts.list({ sort: 'title' })).map((s) => s.title);
    expect(titles.indexOf('Écrire vite')).toBeLessThan(titles.indexOf('Привет'));
  });

  it('keeps vowel signs, viramas, tone marks and kana voicing marks significant in search', async () => {
    const { scripts } = await setup();
    const pairs: [query: string, title: string][] = [
      ['パン', 'ハンバーガーの作り方'],
      ['काम', 'कम समय में वीडियो'],
      ['की', 'कमल'],
      ['ดี', 'ด่วน ข่าว'],
      ['বাংলা', 'বংল'],
    ];
    for (const [, title] of pairs) await scripts.create({ title, body: '' });
    for (const [query] of pairs) {
      expect((await scripts.list({ query })).map((s) => s.title)).toEqual([]);
    }
    // True matches still match.
    const hi = await scripts.create({ title: 'पानी की बोतल', body: '' });
    const ja = await scripts.create({ title: 'パン屋の朝', body: '' });
    const th = await scripts.create({ title: 'สวัสดี ครับ', body: '' });
    const bn = await scripts.create({ title: 'বাংলা ভাষা', body: '' });
    expect((await scripts.list({ query: 'पानी' })).map((s) => s.id)).toEqual([hi.id]);
    expect((await scripts.list({ query: 'パン' })).map((s) => s.id)).toEqual([ja.id]);
    expect((await scripts.list({ query: 'สวัสดี' })).map((s) => s.id)).toEqual([th.id]);
    expect((await scripts.list({ query: 'বাংলা' })).map((s) => s.id)).toEqual([bn.id]);
    // Half-width katakana and full-width Latin still fold to their usual forms.
    expect((await scripts.list({ query: 'ﾊﾟﾝ' })).map((s) => s.id)).toEqual([ja.id]);
    const wide = await scripts.create({ title: 'Ｈｏｏｋ ｉｄｅａｓ', body: '' });
    expect((await scripts.list({ query: 'hook' })).map((s) => s.id)).toEqual([wide.id]);
    // Arabic harakat and Latin accents still fold away, in both directions.
    const ar = await scripts.create({ title: 'كِتَابٌ جَدِيدٌ', body: '' });
    expect((await scripts.list({ query: 'كتاب' })).map((s) => s.id)).toEqual([ar.id]);
    const plainAr = await scripts.create({ title: 'مدرسة', body: '' });
    expect((await scripts.list({ query: 'مَدْرَسَة' })).map((s) => s.id)).toEqual([plainAr.id]);
    const cafe = await scripts.create({ title: 'Café opening', body: '' });
    expect((await scripts.list({ query: 'cafe' })).map((s) => s.id)).toEqual([cafe.id]);
    expect((await scripts.list({ query: 'CAFÉ' })).map((s) => s.id)).toEqual([cafe.id]);
    // Variation selectors only pick emoji or text style: '❤️' and '❤' find each other.
    const heart = await scripts.create({ title: 'I \u2764 this', body: '' });
    expect((await scripts.list({ query: '\u2764\uFE0F' })).map((s) => s.id)).toEqual([heart.id]);
    const emojiHeart = await scripts.create({ title: 'Love \u2764\uFE0F it', body: '' });
    expect((await scripts.list({ query: 'love \u2764' })).map((s) => s.id)).toEqual([emojiHeart.id]);
  });

  it('matches apostrophe and quote variants in search (iOS Smart Punctuation, Hebrew geresh)', async () => {
    const { scripts } = await setup();
    const straight = await scripts.create({ title: 'Intro', body: "Here's the plan, the \"big\" one" });
    const curly = await scripts.create({ title: 'Outro', body: 'That\u2019s all, the \u201Cend\u201D' });
    const he = await scripts.create({ title: 'Hebrew', body: 'ג\u05F3ירפה ו צה\u05F4ל' });
    // Curly query finds a straight body.
    expect((await scripts.list({ query: 'here\u2019s' })).map((s) => s.id)).toEqual([straight.id]);
    expect((await scripts.list({ query: '\u201Cbig\u201D' })).map((s) => s.id)).toEqual([straight.id]);
    // Straight query finds a curly body.
    expect((await scripts.list({ query: "that's" })).map((s) => s.id)).toEqual([curly.id]);
    expect((await scripts.list({ query: '"end"' })).map((s) => s.id)).toEqual([curly.id]);
    // Other apostrophe look-alikes fold too.
    for (const q of ['that\u2018s', 'that\u201Bs', 'that\u02BCs', 'that`s', 'that\u00B4s']) {
      expect((await scripts.list({ query: q })).map((s) => s.id)).toEqual([curly.id]);
    }
    // Hebrew geresh and gershayim match their ASCII stand-ins, both ways.
    expect((await scripts.list({ query: "ג'ירפה" })).map((s) => s.id)).toEqual([he.id]);
    expect((await scripts.list({ query: 'צה"ל' })).map((s) => s.id)).toEqual([he.id]);
    const heAscii = await scripts.create({ title: 'Hebrew ASCII', body: 'צה"ל' });
    expect((await scripts.list({ query: 'צה\u201Dל' })).map((s) => s.id).sort()).toEqual([he.id, heAscii.id].sort());
  });

  it('matches German ß and ss both ways in search', async () => {
    const { scripts } = await setup();
    const street = await scripts.create({ title: 'Straße', body: 'Die Größe zählt' });
    const caps = await scripts.create({ title: 'Schild', body: 'HAUPTSTRASSE 5' });
    const capitalEszett = await scripts.create({ title: 'Plakat', body: 'GROẞE PAUSE' });
    expect((await scripts.list({ query: 'strasse' })).map((s) => s.id).sort()).toEqual([street.id, caps.id].sort());
    expect((await scripts.list({ query: 'GROSSE' })).map((s) => s.id).sort()).toEqual([street.id, capitalEszett.id].sort());
    expect((await scripts.list({ query: 'straße' })).map((s) => s.id).sort()).toEqual([street.id, caps.id].sort());
    expect((await scripts.list({ query: 'größe' })).map((s) => s.id).sort()).toEqual([street.id, capitalEszett.id].sort());
  });

  it('finds a phrase across a line break, extra spaces and reading marks in search', async () => {
    const { scripts } = await setup();
    const lines = await scripts.create({ title: 'Lines', body: 'Welcome to\nthe show' });
    const spaced = await scripts.create({ title: 'Spaced', body: 'Hold  it\t\tthere' });
    const emphasis = await scripts.create({ title: 'Emphasis', body: 'Say *this* now' });
    const pause = await scripts.create({ title: 'Pause', body: 'Then wait // now' });
    const doubleTitle = await scripts.create({ title: 'Big  launch', body: '' });
    expect((await scripts.list({ query: 'to the' })).map((s) => s.id)).toEqual([lines.id]);
    expect((await scripts.list({ query: 'hold it there' })).map((s) => s.id)).toEqual([spaced.id]);
    expect((await scripts.list({ query: 'say this now' })).map((s) => s.id)).toEqual([emphasis.id]);
    expect((await scripts.list({ query: 'say *this* now' })).map((s) => s.id)).toEqual([emphasis.id]);
    expect((await scripts.list({ query: 'wait now' })).map((s) => s.id)).toEqual([pause.id]);
    expect((await scripts.list({ query: 'big launch' })).map((s) => s.id)).toEqual([doubleTitle.id]);
    expect((await scripts.list({ query: 'big  launch' })).map((s) => s.id)).toEqual([doubleTitle.id]);
    // Stored text is unchanged; only the search comparison ignores the marks and spacing.
    expect((await scripts.get(emphasis.id))?.body).toBe('Say *this* now');
    // A URL's // is not a pause mark, and a query of only marks still finds the scripts that have them.
    const url = await scripts.create({ title: 'Link', body: 'see https://example.com' });
    expect((await scripts.list({ query: 'https://example' })).map((s) => s.id)).toEqual([url.id]);
    expect((await scripts.list({ query: '//' })).map((s) => s.id).sort()).toEqual([pause.id, url.id].sort());
    // While '*this*' is being typed, the half-typed queries keep finding the script.
    for (const partial of ['*', 'say *th', 'say *this', 'this*', '*this']) {
      expect((await scripts.list({ query: partial })).map((s) => s.id)).toContain(emphasis.id);
    }
  });

  it('lists scripts by folder and keeps search and sort inside the folder', async () => {
    const { scripts, folders } = await setup();
    const f = await folders.create('Series');
    const ep2 = await scripts.create({ title: 'Episode 2', body: 'second', folderId: f.id });
    const ep1 = await scripts.create({ title: 'Episode 1', body: 'first', folderId: f.id });
    const loose = await scripts.create({ title: 'Loose idea', body: 'first thought' });
    await scripts.update(ep1.id, { favorite: true });

    expect((await scripts.list({ folderId: f.id, sort: 'title' })).map((s) => s.id)).toEqual([ep1.id, ep2.id]);
    expect((await scripts.list({ folderId: f.id, query: 'first' })).map((s) => s.id)).toEqual([ep1.id]);
    expect((await scripts.list({ folderId: null })).map((s) => s.id)).toEqual([loose.id]);
    expect((await scripts.list({ folderId: f.id, favoritesOnly: true })).map((s) => s.id)).toEqual([ep1.id]);
    expect(await scripts.list()).toHaveLength(3);
  });

  it('moving does not change the last-edited time; duplicates stay in the folder', async () => {
    const { scripts, folders } = await setup();
    const f = await folders.create('Drafts');
    const s = await scripts.create({ title: 'x', body: 'y' });
    await scripts.moveToFolder(s.id, f.id);
    const moved = await scripts.get(s.id);
    expect(moved).toMatchObject({ folderId: f.id, updatedAt: s.updatedAt });
    expect((await scripts.duplicate(s.id, '(copy)'))?.folderId).toBe(f.id);
    await scripts.moveToFolder(s.id, null);
    expect((await scripts.get(s.id))?.folderId).toBeNull();
  });

  it('deleting a folder moves its scripts to No folder and never deletes them', async () => {
    const { scripts, folders } = await setup();
    const f = await folders.create('Old campaign');
    const a = await scripts.create({ title: 'a', body: 'keep me', folderId: f.id });
    const b = await scripts.create({ title: 'b', body: 'trash', folderId: f.id });
    await scripts.remove(b.id); // soft-deleted, still undoable
    await folders.remove(f.id);

    expect(await folders.get(f.id)).toBeNull();
    expect(await scripts.get(a.id)).toMatchObject({ body: 'keep me', folderId: null });
    await scripts.restore(b.id);
    expect((await scripts.get(b.id))?.folderId).toBeNull();
    expect(await scripts.list({ folderId: null })).toHaveLength(2);
  });

  it('normalizes folder names', () => {
    expect(normalizeFolderName('  a \n  b ')).toBe('a b');
    expect(normalizeFolderName('x'.repeat(60))).toHaveLength(40);
  });
});

describe('RecordingRepository', () => {
  it('stores recordings and captions', async () => {
    const { recordings } = await setup();
    const r = await recordings.add({
      scriptId: null,
      fileName: 'rec1.mov',
      durationMs: 5000,
      width: 1080,
      height: 1920,
      status: 'ready',
    });
    await recordings.saveCaptions(r.id, [{ id: 'c1', startMs: 0, endMs: 1000, text: 'Hi' }], 'clean', 'upper');
    await recordings.markSavedToLibrary(r.id);
    const got = await recordings.get(r.id);
    expect(got).toMatchObject({ captionStyle: 'clean', captionPosition: 'upper', savedToLibrary: true, durationMs: 5000 });
    expect(got?.cues?.[0]?.text).toBe('Hi');
    expect(await recordings.knownFileNames()).toEqual(new Set(['rec1.mov']));
    await recordings.remove(r.id);
    expect(await recordings.list()).toEqual([]);
  });

  it('dates a take at the given time (a recovered take keeps its file time), else now', async () => {
    const { recordings } = await setup();
    const old = await recordings.add({ scriptId: null, fileName: 'old.mp4', durationMs: 1, width: null, height: null, status: 'recovered', createdAt: 500 });
    const fresh = await recordings.add({ scriptId: null, fileName: 'new.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    expect(old.createdAt).toBe(500);
    expect((await recordings.get(old.id))?.createdAt).toBe(500);
    expect(fresh.createdAt).toBeGreaterThan(1000);
    // Sorted by when they were recorded, not by when they were registered.
    expect((await recordings.list()).map((r) => r.fileName)).toEqual(['new.mp4', 'old.mp4']);
  });
});

describe('list limits (Home shows the latest three)', () => {
  it('returns the same first rows as the full list, in SQL when possible', async () => {
    const { scripts, recordings } = await setup();
    for (let i = 0; i < 6; i++) {
      await scripts.create({ title: `S${i}`, body: i % 2 ? 'match me' : 'other' });
      await recordings.add({ scriptId: null, fileName: `r${i}.mp4`, durationMs: 1000, width: null, height: null, status: 'ready' });
    }
    expect(await scripts.list({ sort: 'recent', limit: 3 })).toEqual((await scripts.list({ sort: 'recent' })).slice(0, 3));
    expect(await recordings.list({ limit: 3 })).toEqual((await recordings.list()).slice(0, 3));
    // Filtered or JS-sorted lists apply the limit after filtering, never before.
    expect((await scripts.list({ query: 'match', limit: 2 })).map((s) => s.body)).toEqual(['match me', 'match me']);
    expect((await scripts.list({ sort: 'title', limit: 2 })).map((s) => s.title)).toEqual(['S0', 'S1']);
  });
});

describe('KeyValueStore', () => {
  it('gets, sets and increments JSON values', async () => {
    const { kv } = await setup();
    expect(await kv.get('missing', 42)).toBe(42);
    await kv.set('settings', { fontSize: 32 });
    expect(await kv.get('settings', {})).toEqual({ fontSize: 32 });
    expect(await kv.increment('vf')).toBe(1);
    expect(await kv.increment('vf')).toBe(2);
    await kv.remove('vf');
    expect(await kv.get('vf', 0)).toBe(0);
  });

  // The free Voice Follow counter lives here: a corrupt value must never become a string or NaN.
  it.each(['"abc"', '-3', '1e309', '2.5', 'null', '{"a":1}', 'not json', '99999999999999999999'])(
    'increments a corrupt stored value %s from 0',
    async (stored) => {
      const { db, kv } = await setup();
      await db.runAsync('INSERT INTO kv (key, value) VALUES (?, ?)', ['vf', stored]);
      const next = await kv.increment('vf');
      expect(next).toBe(1);
      expect(await kv.get('vf', 0)).toBe(1);
    },
  );

  it('keeps a valid count and adds to it', async () => {
    const { kv } = await setup();
    await kv.set('vf', 7);
    expect(await kv.increment('vf')).toBe(8);
    expect(await kv.increment('vf', 2)).toBe(10);
    expect(await kv.get('vf', 0)).toBe(10);
  });

  it('counts two concurrent increments as two', async () => {
    const { kv } = await setup();
    await kv.set('vf', 3);
    const results = await Promise.all([kv.increment('vf'), kv.increment('vf')]);
    expect(results.sort()).toEqual([4, 5]);
    expect(await kv.get('vf', 0)).toBe(5);
  });

  it('toUsageCount accepts only finite non-negative integers', () => {
    expect(toUsageCount(4)).toBe(4);
    expect(toUsageCount(0)).toBe(0);
    for (const bad of [-3, 2.5, Infinity, NaN, '3', null, undefined, {}, Number.MAX_SAFE_INTEGER + 2]) {
      expect(toUsageCount(bad)).toBe(0);
    }
  });
});

describe('RecordingRepository list summaries', () => {
  it('matches the full list minus caption text, with hasCues only for non-empty captions', async () => {
    const { recordings } = await setup();
    const a = await recordings.add({ scriptId: null, fileName: 'a.mp4', durationMs: 1000, width: null, height: null, status: 'ready' });
    const b = await recordings.add({ scriptId: 's', fileName: 'b.mp4', durationMs: 2000, width: 1080, height: 1920, status: 'recovered' });
    const c = await recordings.add({ scriptId: null, fileName: 'c.mp4', durationMs: 3000, width: null, height: null, status: 'ready' });
    await recordings.saveCaptions(a.id, [{ id: 'c1', startMs: 0, endMs: 500, text: 'Hi' }] as never, 'bold', 'upper');
    await recordings.saveCaptions(c.id, [] as never, 'clean');
    const full = await recordings.list();
    const sums = await recordings.listSummaries();
    expect(sums.map((s) => s.id)).toEqual(full.map((r) => r.id));
    for (const [i, s] of sums.entries()) {
      const { cues, ...rest } = full[i]!;
      // No take here has a stored script, so none has a title (B113).
      expect(s).toEqual({ ...rest, hasCues: !!cues?.length, scriptTitle: null });
      expect('cues' in s).toBe(false);
    }
    expect(sums.find((s) => s.id === b.id)).toMatchObject({ status: 'recovered', hasCues: false });
    expect(await recordings.listSummaries({ limit: 2 })).toHaveLength(2);
    expect((await recordings.getByFileName('b.mp4'))?.id).toBe(b.id);
    expect(await recordings.getByFileName('nope.mp4')).toBeNull();
  });

  // Captions saved before blank cues were dropped on save can hold only cues whose text is blank.
  // The list must agree with hasCaptionText (what the take, export and editor screens use).
  it('does not mark a take captioned when every stored caption is blank (legacy rows)', async () => {
    const { db, recordings } = await setup();
    const rows: Record<string, string | null> = {
      'blank.mp4': JSON.stringify([
        { id: 'c1', startMs: 0, endMs: 500, text: '' },
        { id: 'c2', startMs: 500, endMs: 900, text: '  \n\t\u00a0\u3000' },
      ]),
      'mixed.mp4': JSON.stringify([
        { id: 'c1', startMs: 0, endMs: 500, text: ' ' },
        { id: 'c2', startMs: 500, endMs: 900, text: 'Hello' },
      ]),
      'no-text.mp4': JSON.stringify([{ id: 'c1', startMs: 0, endMs: 500 }]),
      'empty.mp4': '[]',
      'corrupt.mp4': '[{"id":"c1","text":"Our secret launch line"',
      'object.mp4': '{"text":"x"}',
      'none.mp4': null,
    };
    for (const [fileName, json] of Object.entries(rows)) {
      const r = await recordings.add({ scriptId: null, fileName, durationMs: 1000, width: null, height: null, status: 'ready' });
      await db.runAsync('UPDATE recordings SET captions_json = ? WHERE id = ?', [json, r.id]);
    }
    const hasCues = Object.fromEntries((await recordings.listSummaries()).map((s) => [s.fileName, s.hasCues]));
    expect(hasCues).toEqual({
      'blank.mp4': false,
      'mixed.mp4': true,
      'no-text.mp4': false,
      'empty.mp4': false,
      'corrupt.mp4': false,
      'object.mp4': false,
      'none.mp4': false,
    });
    // Nothing is deleted: the stored captions stay as they were.
    expect((await recordings.getByFileName('blank.mp4'))?.cues).toHaveLength(2);
  });

  // B113: take rows name their script; the editor lists only its own takes.
  it('carries the title of a live script (LEFT JOIN), null for no script or a deleted one', async () => {
    const { recordings, scripts } = await setup();
    const live = await scripts.create({ title: 'Product launch', body: 'x' });
    const gone = await scripts.create({ title: 'Old idea', body: 'y' });
    await scripts.remove(gone.id);
    await recordings.add({ scriptId: live.id, fileName: 'a.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    await recordings.add({ scriptId: null, fileName: 'b.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    await recordings.add({ scriptId: gone.id, fileName: 'c.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    await recordings.add({ scriptId: 'missing', fileName: 'd.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    const titles = Object.fromEntries((await recordings.listSummaries()).map((r) => [r.fileName, r.scriptTitle]));
    expect(titles).toEqual({ 'a.mp4': 'Product launch', 'b.mp4': null, 'c.mp4': null, 'd.mp4': null });
    // Every take is still listed: the join never hides one.
    expect(await recordings.listSummaries()).toHaveLength(4);
  });

  it('filters by script, newest first, and still honours the limit', async () => {
    const { recordings } = await setup();
    await recordings.add({ scriptId: 's1', fileName: 'a.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    await recordings.add({ scriptId: 's2', fileName: 'b.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    await recordings.add({ scriptId: 's1', fileName: 'c.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    await recordings.add({ scriptId: null, fileName: 'd.mp4', durationMs: 1, width: null, height: null, status: 'ready' });
    expect((await recordings.listSummaries({ scriptId: 's1' })).map((r) => r.fileName)).toEqual(['c.mp4', 'a.mp4']);
    expect((await recordings.listSummaries({ scriptId: 's1', limit: 1 })).map((r) => r.fileName)).toEqual(['c.mp4']);
    expect(await recordings.listSummaries({ scriptId: 'none' })).toEqual([]);
    expect(await recordings.countForScript('s1')).toBe(2);
    expect(await recordings.countForScript('none')).toBe(0);
  });

  it('stays fast with hundreds of long captioned takes (caption JSON is not loaded or parsed in JS)', async () => {
    const { db, recordings } = await setup();
    const cues = Array.from({ length: 300 }, (_, i) => ({ id: `c${i}`, startMs: i * 2000, endMs: i * 2000 + 1800, text: 'some caption words here' }));
    for (let i = 0; i < 300; i++) {
      const r = await recordings.add({ scriptId: null, fileName: `t${i}.mp4`, durationMs: 600_000, width: null, height: null, status: 'ready' });
      await recordings.saveCaptions(r.id, cues as never, 'clean');
    }
    // Counted work instead of comparing two timings (which flips on a loaded machine): what the
    // database hands to JS, and how often JS parses JSON.
    const fetched: object[] = [];
    const getAll = db.getAllAsync.bind(db);
    db.getAllAsync = async <T,>(sql: string, params: Parameters<typeof getAll>[1]) => {
      const rows = await getAll<T>(sql, params);
      fetched.push(...(rows as object[]));
      return rows;
    };
    const parse = jest.spyOn(JSON, 'parse');
    try {
      const summaries = await recordings.listSummaries();
      expect(summaries).toHaveLength(300);
      expect(summaries.every((r) => r.hasCues && !('cues' in r))).toBe(true);
      // No caption payload crosses into JS, and none is parsed.
      expect(fetched).toHaveLength(300);
      expect(fetched.some((row) => 'captions_json' in row)).toBe(false);
      expect(parse).not.toHaveBeenCalled();
      // The spies do see caption loading: the full list fetches and parses every take's captions.
      fetched.length = 0;
      const full = await recordings.list();
      expect(full.every((r) => r.cues?.length === 300)).toBe(true);
      expect(fetched.filter((row) => typeof (row as { captions_json?: unknown }).captions_json === 'string')).toHaveLength(300);
      expect(parse).toHaveBeenCalledTimes(300);
    } finally {
      parse.mockRestore();
    }
  });
});

describe('RecordingRepository best take and note', () => {
  const take = (recordings: RecordingRepository, scriptId: string | null, fileName: string) =>
    recordings.add({ scriptId, fileName, durationMs: 1000, width: null, height: null, status: 'ready' });

  it('keeps one best take per script and leaves other scripts alone', async () => {
    const { recordings } = await setup();
    const a1 = await take(recordings, 's1', 'a1.mp4');
    const a2 = await take(recordings, 's1', 'a2.mp4');
    const b1 = await take(recordings, 's2', 'b1.mp4');
    const loose = await take(recordings, null, 'n1.mp4');
    expect(a1).toMatchObject({ isBest: false, note: null });

    await recordings.setBest(a1.id, true);
    await recordings.setBest(b1.id, true);
    await recordings.setBest(loose.id, true);
    await recordings.setBest(a2.id, true);
    const best = Object.fromEntries((await recordings.listSummaries()).map((r) => [r.fileName, r.isBest]));
    expect(best).toEqual({ 'a1.mp4': false, 'a2.mp4': true, 'b1.mp4': true, 'n1.mp4': true });

    await recordings.setBest(a2.id, false);
    expect((await recordings.get(a2.id))?.isBest).toBe(false);
    expect((await recordings.get(b1.id))?.isBest).toBe(true);
  });

  it('saves a trimmed, capped note and clears it when empty', async () => {
    const { recordings } = await setup();
    const r = await take(recordings, 's1', 'a.mp4');
    expect(await recordings.setNote(r.id, '  good energy,\n flubbed line 3  ')).toBe('good energy, flubbed line 3');
    expect((await recordings.get(r.id))?.note).toBe('good energy, flubbed line 3');
    expect((await recordings.listSummaries())[0]?.note).toBe('good energy, flubbed line 3');
    expect((await recordings.setNote(r.id, 'x'.repeat(400)))?.length).toBe(280);
    expect(await recordings.setNote(r.id, '   ')).toBeNull();
    expect((await recordings.get(r.id))?.note).toBeNull();
  });
});

describe('RecordingRepository row mapping and updates', () => {
  const input = { scriptId: 's1', fileName: 'take.mp4', durationMs: 4000, width: 1080, height: 1920, status: 'ready' as const };

  it('returns the documented defaults from add and reads the same back', async () => {
    const { recordings } = await setup();
    const r = await recordings.add(input);
    const expected = {
      ...input,
      id: 'id1',
      createdAt: 1010,
      cues: null,
      captionStyle: null,
      captionPosition: 'lower',
      savedToLibrary: false,
      audioMissing: false,
      isBest: false,
      note: null,
    };
    expect(r).toEqual(expected);
    expect(await recordings.get(r.id)).toEqual(expected);
  });

  it('keeps a take saved without sound flagged until the merged file replaces it', async () => {
    const { recordings } = await setup();
    const silent = await recordings.add({ ...input, fileName: 'silent.mp4', audioMissing: true });
    const other = await recordings.add({ ...input, fileName: 'other.mp4', audioMissing: true });
    expect(silent.audioMissing).toBe(true);
    expect(await recordings.get(silent.id)).toMatchObject({ fileName: 'silent.mp4', audioMissing: true });

    expect(await recordings.replaceWithMerged(silent.id, 'merged.mp4')).toBe(true);
    expect(await recordings.replaceWithMerged('gone', 'gone_av.mp4')).toBe(false);
    expect(await recordings.get(silent.id)).toMatchObject({ fileName: 'merged.mp4', audioMissing: false });
    expect(await recordings.getByFileName('silent.mp4')).toBeNull();
    // Only that take changes.
    expect(await recordings.get(other.id)).toMatchObject({ fileName: 'other.mp4', audioMissing: true });
  });

  it('clears saved-to-Photos when the merged file replaces a take saved to Photos without sound', async () => {
    const { recordings } = await setup();
    const silent = await recordings.add({ ...input, fileName: 'silent.mp4', audioMissing: true });
    const other = await recordings.add({ ...input, fileName: 'other.mp4', audioMissing: true });
    await recordings.markSavedToLibrary(silent.id);
    await recordings.markSavedToLibrary(other.id);

    expect(await recordings.replaceWithMerged(silent.id, 'silent_av.mp4')).toBe(true);
    // The copy in Photos is the silent file; the take's file (with sound) was never saved there.
    expect(await recordings.get(silent.id)).toMatchObject({ fileName: 'silent_av.mp4', audioMissing: false, savedToLibrary: false });
    expect((await recordings.listSummaries()).find((r) => r.id === silent.id)?.savedToLibrary).toBe(false);
    // Only that take changes.
    expect(await recordings.get(other.id)).toMatchObject({ savedToLibrary: true });
  });

  it('unmarking a take leaves the best mark of the other takes alone', async () => {
    const { recordings } = await setup();
    const a1 = await recordings.add({ ...input, fileName: 'a1.mp4' });
    const a2 = await recordings.add({ ...input, fileName: 'a2.mp4' });
    await recordings.setBest(a1.id, true);
    await recordings.setBest(a2.id, false);
    expect((await recordings.get(a1.id))?.isBest).toBe(true);
    expect((await recordings.get(a2.id))?.isBest).toBe(false);
  });

  it('maps every caption position and falls back to lower for unknown stored values', async () => {
    const { db, recordings } = await setup();
    const r = await recordings.add(input);
    await recordings.saveCaptions(r.id, [], 'clean', 'middle');
    expect((await recordings.get(r.id))?.captionPosition).toBe('middle');
    await recordings.saveCaptions(r.id, [], 'clean', 'upper');
    expect((await recordings.get(r.id))?.captionPosition).toBe('upper');
    await recordings.saveCaptions(r.id, [], 'clean');
    // The default is stored as such, not only mapped on read.
    expect(await db.getFirstAsync<{ caption_position: string }>('SELECT caption_position FROM recordings WHERE id = ?', [r.id])).toEqual({
      caption_position: 'lower',
    });
    await db.runAsync('UPDATE recordings SET caption_position = ? WHERE id = ?', ['sideways', r.id]);
    expect((await recordings.get(r.id))?.captionPosition).toBe('lower');
    await db.runAsync('UPDATE recordings SET caption_position = ? WHERE id = ?', ['', r.id]);
    expect((await recordings.get(r.id))?.captionPosition).toBe('lower');
  });

  it('maps saved-to-library, status and missing audio flags from the stored row', async () => {
    const { db, recordings } = await setup();
    const r = await recordings.add({ ...input, status: 'recovered' });
    expect(await recordings.get(r.id)).toMatchObject({ savedToLibrary: false, status: 'recovered', audioMissing: false });
    await db.runAsync('UPDATE recordings SET status = ?, audio_missing = 1 WHERE id = ?', ['something-new', r.id]);
    await recordings.markSavedToLibrary(r.id);
    expect(await recordings.get(r.id)).toMatchObject({ savedToLibrary: true, status: 'ready', audioMissing: true });
    expect((await recordings.listSummaries())[0]).toMatchObject({ savedToLibrary: true, status: 'ready', audioMissing: true });
  });

  it('reads missing, corrupt or non-list caption JSON as no captions', async () => {
    const { db, recordings } = await setup();
    const r = await recordings.add(input);
    expect((await recordings.get(r.id))?.cues).toBeNull();
    for (const bad of ['', '{not json', '{"id":"c1"}', 'null', '42']) {
      await db.runAsync('UPDATE recordings SET captions_json = ? WHERE id = ?', [bad, r.id]);
      expect((await recordings.get(r.id))?.cues).toBeNull();
    }
    await db.runAsync('UPDATE recordings SET captions_json = ? WHERE id = ?', ['[]', r.id]);
    expect((await recordings.get(r.id))?.cues).toEqual([]);
  });
});

describe('normalizeTakeNote', () => {
  it('trims before and after capping, so neither leading nor cut-off spaces are kept', () => {
    // A space right at the cap is dropped instead of being kept as the last character.
    expect(normalizeTakeNote(`${'a'.repeat(279)} b`)).toBe('a'.repeat(279));
    // Leading whitespace does not use up the cap.
    expect(normalizeTakeNote(`  ${'b'.repeat(300)}`)).toBe('b'.repeat(TAKE_NOTE_MAX));
    expect(normalizeTakeNote('\n\t ')).toBeNull();
  });

  it.each(['\u200B', '\u2060', '\uFEFF', '\u061C', '\u00AD', '\u200D', '\uFE0F', '\u{E0041}'])('a note of only invisible characters (%j) is no note', (c) => {
    expect(normalizeTakeNote(c)).toBeNull();
    expect(normalizeTakeNote(` ${c}${c} ${c}`)).toBeNull();
  });

  it('keeps the invisible characters inside a real note', () => {
    const note = '\u{1F468}\u200D\u{1F4BB} \u0645\u06CC\u200C\u062E\u0648\u0627\u0645';
    expect(normalizeTakeNote(note)).toBe(note);
  });
});

describe('corrupt captions JSON (B35)', () => {
  it('reads as no captions and leaves a local log entry without the caption text', async () => {
    const { db, recordings } = await setup();
    const r = await recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 1000, width: null, height: null, status: 'ready' });
    await db.runAsync('UPDATE recordings SET captions_json = ? WHERE id = ?', ['[{"id":"c1","text":"Our secret launch line"', r.id]);
    await diagnosticsLog.clear();
    expect((await recordings.get(r.id))?.cues).toBeNull();
    const entries = diagnosticsLog.entries();
    expect(entries).toEqual([expect.objectContaining({ source: 'storage', code: 'captions_json_invalid' })]);
    expect(JSON.stringify(entries)).not.toContain('secret');
  });

  it('logs captions JSON that parses but is not a list', async () => {
    const { db, recordings } = await setup();
    const r = await recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 1000, width: null, height: null, status: 'ready' });
    await db.runAsync('UPDATE recordings SET captions_json = ? WHERE id = ?', ['{"text":"x"}', r.id]);
    await diagnosticsLog.clear();
    expect((await recordings.get(r.id))?.cues).toBeNull();
    expect(diagnosticsLog.entries().map((e) => e.code)).toEqual(['captions_json_invalid']);
  });

  it('does not log takes that simply have no captions', async () => {
    const { recordings } = await setup();
    const r = await recordings.add({ scriptId: null, fileName: 'take.mp4', durationMs: 1000, width: null, height: null, status: 'ready' });
    await diagnosticsLog.clear();
    expect((await recordings.get(r.id))?.cues).toBeNull();
    expect(diagnosticsLog.entries()).toEqual([]);
  });
});

// Bug hunt round 48: folder names and take notes kept U+0000. expo-sqlite on iOS binds text as a C
// string, so 'Ideas\u0000x' was stored as 'Ideas' (a second 'Ideas' folder, past the duplicate-name
// rule), a NUL-only name became a blank folder, and a take note was saved cut at the NUL.
describe('U+0000 in folder names and take notes', () => {
  /** The test repositories over a database that binds text the way iOS does: everything from the first NUL on is lost. */
  async function iosSetup() {
    const db = createTestDb();
    await migrate(db);
    const iosDb = {
      ...db,
      runAsync: (sql: string, params: Parameters<typeof db.runAsync>[1]) =>
        db.runAsync(
          sql,
          params.map((p) => (typeof p === 'string' && p.includes('\u0000') ? p.slice(0, p.indexOf('\u0000')) : p)),
        ),
    };
    let n = 0;
    const deps = { db: iosDb, now: () => 1000 + ++n, newId: () => `id${n}` };
    return { folders: new FolderRepository(deps), recordings: new RecordingRepository(deps) };
  }

  it('create and rename keep the whole folder name without the NUL', async () => {
    const { folders } = await iosSetup();
    await folders.create('Ideas');
    const f = await folders.create('Ideas\u0000x');
    expect(f.name).toBe('Ideasx');
    await folders.rename(f.id, 'Hoo\u0000ks');
    expect((await folders.list()).map((x) => x.name)).toEqual(['Ideas', 'Hooks']);
    await expect(folders.create('ide\u0000as')).rejects.toThrow('A folder with this name already exists');
  });

  it('a name made only of NUL counts as empty', async () => {
    const { folders } = await iosSetup();
    expect(normalizeFolderName('\u0000 \u0000')).toBe('');
    await expect(folders.create('\u0000')).rejects.toThrow('Folder name is empty');
    const f = await folders.create('Ads');
    await folders.rename(f.id, '\u0000\u0000');
    expect((await folders.list()).map((x) => x.name)).toEqual(['Ads']);
  });

  it('setNote saves the whole take note without the NUL', async () => {
    const { recordings } = await iosSetup();
    const r = await recordings.add({ scriptId: 's1', fileName: 'a.mp4', durationMs: 1000, width: null, height: null, status: 'ready' });
    expect(await recordings.setNote(r.id, 'good\u0000 energy')).toBe('good energy');
    expect((await recordings.get(r.id))?.note).toBe('good energy');
    expect(normalizeTakeNote('\u0000')).toBeNull();
  });
});
