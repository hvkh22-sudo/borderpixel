/**
 * @jest-environment node
 */
/* F6: the pending mark of a free Voice Follow take turns into one used take once the take is saved.
 * Real SQLite repositories. */
import { createRepos } from '../../../app/__tests__/testUtils';
import {
  countSavedVoiceFollowTakes,
  countVoiceFollowTake,
  markVoiceFollowTake,
  takeKey,
  USAGE_VF_KEY,
} from '../voiceFollowUsage';

const take = (fileName: string, over: object = {}) => ({
  scriptId: null,
  fileName,
  durationMs: 1000,
  width: 1080,
  height: 1920,
  status: 'recovered' as const,
  ...over,
});

it('names a take the same for its raw and merged files', () => {
  expect(takeKey('/docs/recordings/take_a.mp4')).toBe('take_a');
  expect(takeKey('take_a_av.mp4')).toBe('take_a');
});

it('counts a marked take once, however often it is asked', async () => {
  const { kv } = await createRepos();
  await markVoiceFollowTake(kv, 'take_a');
  const results = await Promise.all([countVoiceFollowTake(kv, 'take_a'), countVoiceFollowTake(kv, 'take_a')]);
  expect(results.filter((r) => r !== null)).toEqual([1]);
  expect(await countVoiceFollowTake(kv, 'take_a')).toBeNull();
  expect(await kv.get(USAGE_VF_KEY, 0)).toBe(1);
});

it('at launch counts the marked takes that are saved, and keeps a mark with no take yet', async () => {
  const repos = await createRepos();
  await markVoiceFollowTake(repos.kv, 'take_a');
  await markVoiceFollowTake(repos.kv, 'take_b');
  await repos.recordings.add(take('take_a_av.mp4'));
  expect(await countSavedVoiceFollowTakes(repos)).toBe(1);
  expect(await countSavedVoiceFollowTakes(repos)).toBeNull();
  await repos.recordings.add(take('take_b.mp4'));
  expect(await countSavedVoiceFollowTakes(repos)).toBe(2);
});

it('does not count a recovered take whose file could not be read', async () => {
  const repos = await createRepos();
  await markVoiceFollowTake(repos.kv, 'take_a');
  await repos.recordings.add(take('take_a.mp4', { durationMs: 0, width: null, height: null }));
  expect(await countSavedVoiceFollowTakes(repos)).toBeNull();
  expect(await repos.kv.get(USAGE_VF_KEY, 0)).toBe(0);
  expect(await repos.kv.keys('usage.voiceFollowPending.')).toEqual([]);
});

it('keeps marks through Delete all, like the other usage counters', async () => {
  const { kv } = await createRepos();
  await markVoiceFollowTake(kv, 'take_a');
  await kv.clearAllExcept(['usage.']);
  expect(await countVoiceFollowTake(kv, 'take_a')).toBe(1);
});
