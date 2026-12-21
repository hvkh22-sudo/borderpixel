/**
 * @jest-environment node
 */
/* Library search folds each unchanged script body once, not once per query. */
import { migrate } from '../migrations';
import { ScriptRepository } from '../repositories';
import { createTestDb } from './nodeSqlite';

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.reject(new Error('no app db in this test')) }));

async function setup() {
  const db = createTestDb();
  await migrate(db);
  let t = 1000;
  let n = 0;
  return new ScriptRepository({ db, now: () => (t += 10), newId: () => `id${++n}` });
}

afterEach(() => jest.restoreAllMocks());

// foldForSearch runs one NFKD normalize per string it folds (ASCII bodies have no quote look-alikes to swap first).
function spyFolds() {
  const normalize = jest.spyOn(String.prototype, 'normalize');
  return (body: string) =>
    normalize.mock.calls.filter((c, i) => c[0] === 'NFKD' && String(normalize.mock.contexts[i]) === body).length;
}

it('folds each unchanged body at most once across searches, and refolds a changed body', async () => {
  const scripts = await setup();
  const bodyA = 'search cache alpha: Café lighting tips for the morning shoot';
  const bodyB = 'search cache beta: keep the phone steady and look at the lens';
  await scripts.create({ title: 'Alpha', body: bodyA });
  const b = await scripts.create({ title: 'Beta', body: bodyB });
  const folds = spyFolds();

  expect((await scripts.list({ query: 'cafe' })).map((s) => s.title)).toEqual(['Alpha']);
  expect((await scripts.list({ query: 'lens' })).map((s) => s.title)).toEqual(['Beta']);
  expect((await scripts.list({ query: 'CAFÉ' })).map((s) => s.title)).toEqual(['Alpha']);
  expect(folds(bodyA)).toBe(1);
  expect(folds(bodyB)).toBe(1);

  const bodyB2 = 'search cache beta: keep the phone steady, then smile';
  await scripts.update(b.id, { body: bodyB2 });
  expect((await scripts.list({ query: 'smile' })).map((s) => s.title)).toEqual(['Beta']);
  expect((await scripts.list({ query: 'lens' })).map((s) => s.title)).toEqual([]);
  expect(folds(bodyB2)).toBe(1);
  expect(folds(bodyA)).toBe(1);
});
