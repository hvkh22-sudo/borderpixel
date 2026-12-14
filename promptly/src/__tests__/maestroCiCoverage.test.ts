/**
 * B64: every top-level Maestro flow (.maestro/NN-*.yaml) has a CI path, and config.yaml's
 * flowsOrder makes each CI folder run execute all its flows in one fixed order, so both platforms
 * run them in the same order.
 *
 * Maestro's rule (maestro-orchestra ExecutionOrderPlanner.getFlowsToRunInSequence, mirrored by
 * `sequenceFor` below): only the longest prefix of flowsOrder whose flows are all selected by the run
 * is run in sequence; the other selected flows run afterwards in directory order (which differs
 * between the Linux and macOS runners). If the run selects some listed flows but not the first one,
 * Maestro stops with "Could not find flows needed for execution in order".
 *
 * A flow has a CI path when one of these holds:
 *  - a "whole folder" run (`maestro ... test .maestro/ --exclude-tags a,b`) in .github/scripts or
 *    .github/workflows selects it: its file matches config.yaml's `flows:` globs and none of its tags
 *    is excluded by that run;
 *  - an `--include-tags x` folder run selects it (x is one of its tags);
 *  - a CI script or workflow names it (e.g. `.maestro/16-media-selftest.yaml`, or a `for f in ...`
 *    list), outside a comment.
 * Plain text scan, no YAML or shell parser: the files use one `key: value` / one command per line.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const MAESTRO = path.join(ROOT, '.maestro');
const GITHUB = path.join(ROOT, '..', '.github');

type Flow = { name: string; tags: string[] };
type FolderRun = { exclude: string[]; include: string[] };
type CiText = { runs: FolderRun[]; code: string };

function stripComment(line: string): string {
  return line.replace(/(^|\s)#.*$/, '');
}

function readTags(text: string): string[] {
  const tags: string[] = [];
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^tags:\s*$/.test(l));
  if (start < 0) return tags;
  for (const raw of lines.slice(start + 1)) {
    const line = stripComment(raw);
    if (/^---/.test(raw) || /^\S/.test(line)) break;
    const m = /^\s+-\s+(\S+)\s*$/.exec(line);
    if (m) tags.push(m[1]!);
  }
  return tags;
}

function topLevelFlows(): Flow[] {
  return fs
    .readdirSync(MAESTRO)
    .filter((f) => /^\d\d-.*\.yaml$/.test(f))
    .sort()
    .map((f) => ({ name: f.replace(/\.yaml$/, ''), tags: readTags(fs.readFileSync(path.join(MAESTRO, f), 'utf8')) }));
}

type Config = { globs: RegExp[]; excludeTags: string[]; flowsOrder: string[] };

/** The list under `key:` (two-space or four-space `- item` lines), comments ignored. */
function yamlList(text: string, key: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^\\s*${key}:\\s*$`).test(l));
  if (start < 0) return [];
  const indent = /^(\s*)/.exec(lines[start]!)![1]!.length;
  const out: string[] = [];
  for (const raw of lines.slice(start + 1)) {
    const line = stripComment(raw);
    if (!line.trim()) continue;
    if (/^(\s*)/.exec(line)![1]!.length <= indent && !/^\s*-/.test(line)) break;
    const m = /^\s*-\s+["']?([^"'\s]+)["']?\s*$/.exec(line);
    if (!m) break;
    out.push(m[1]!);
  }
  return out;
}

function globToRegex(glob: string): RegExp {
  return new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
}

function readConfig(): Config {
  const text = fs.readFileSync(path.join(MAESTRO, 'config.yaml'), 'utf8');
  return {
    globs: yamlList(text, 'flows').map(globToRegex),
    excludeTags: yamlList(text, 'excludeTags'),
    flowsOrder: yamlList(text, 'flowsOrder'),
  };
}

function ciFiles(): string[] {
  const dirs = [path.join(GITHUB, 'scripts'), path.join(GITHUB, 'workflows')];
  return dirs.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d).map((f) => path.join(d, f)) : [])).filter((f) => /\.(sh|ya?ml)$/.test(f));
}

/** Folder runs and comment-free code from CI shell/workflow text. */
function parseCi(texts: string[]): CiText {
  const runs: FolderRun[] = [];
  const code: string[] = [];
  for (const text of texts) {
    for (const raw of text.split('\n')) {
      if (/^\s*#/.test(raw)) continue;
      code.push(raw);
      // `maestro [--device X] test [-e K=V ...] .maestro/ [--exclude-tags a,b] [--include-tags c]`
      if (!/\bmaestro\b.*\btest\b.*\s\.maestro\/(\s|$)/.test(raw)) continue;
      const list = (flag: string) => (new RegExp(`--${flag}\\s+([\\w,-]+)`).exec(raw)?.[1] ?? '').split(',').filter(Boolean);
      runs.push({ exclude: list('exclude-tags'), include: list('include-tags') });
    }
  }
  return { runs, code: code.join('\n') };
}

/** Why the flow runs on CI, or null when nothing runs it. */
function ciPath(flow: Flow, config: Pick<Config, 'globs'>, ci: CiText): string | null {
  const inFolder = config.globs.some((g) => g.test(`${flow.name}.yaml`));
  for (const run of ci.runs) {
    if (!inFolder) break;
    if (run.include.length > 0) {
      if (flow.tags.some((t) => run.include.includes(t))) return `folder run --include-tags ${run.include.join(',')}`;
    } else if (!flow.tags.some((t) => run.exclude.includes(t))) {
      return `folder run --exclude-tags ${run.exclude.join(',')}`;
    }
  }
  const escaped = flow.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`(^|[^\\w-])${escaped}([^\\w-]|$)`, 'm').test(ci.code)) return 'named in a CI script';
  return null;
}

/**
 * The flows Maestro runs in sequence for a run that selected `selected`, or 'error' when Maestro
 * would refuse the run. Mirrors ExecutionOrderPlanner.getFlowsToRunInSequence.
 */
function sequenceFor(selected: readonly string[], flowsOrder: readonly string[]): string[] | 'error' {
  const listed = selected.filter((n) => flowsOrder.includes(n));
  if (flowsOrder.length === 0 || listed.length === 0) return [];
  const prefix: string[] = [];
  for (const n of flowsOrder) {
    if (!listed.includes(n)) break;
    prefix.push(n);
  }
  return prefix.length === 0 ? 'error' : prefix;
}

/** Flows a folder run selects: inside config.yaml's globs, with the run's tag filters applied. */
function selectedBy(flows: Flow[], config: Config, run: FolderRun): string[] {
  const exclude = [...run.exclude, ...config.excludeTags];
  return flows
    .filter((f) => config.globs.some((g) => g.test(`${f.name}.yaml`)))
    .filter((f) => run.include.length === 0 || f.tags.some((t) => run.include.includes(t)))
    .filter((f) => !f.tags.some((t) => exclude.includes(t)))
    .map((f) => f.name);
}

/** Flows a plain `maestro test .maestro/` picks up with config.yaml alone. */
function locallySelected(flows: Flow[], config: Config): string[] {
  return flows.filter((f) => config.globs.some((g) => g.test(`${f.name}.yaml`)) && !f.tags.some((t) => config.excludeTags.includes(t))).map((f) => f.name);
}

describe('Maestro flows have a CI path (B64)', () => {
  const flows = topLevelFlows();
  const config = readConfig();
  const ci = parseCi(ciFiles().map((f) => fs.readFileSync(f, 'utf8')));

  it('finds the flows, the config and the CI folder runs', () => {
    expect(flows.length).toBeGreaterThanOrEqual(20);
    expect(config.globs.length).toBeGreaterThan(0);
    expect(ci.runs.some((r) => r.exclude.includes('camera'))).toBe(true);
  });

  it('every top-level flow is run by CI (core folder run, a tag run, or named in a script)', () => {
    const orphans = flows.filter((f) => ciPath(f, config, ci) === null).map((f) => f.name);
    expect(orphans).toEqual([]);
  });

  it('flags a flow that nothing runs (the check is not vacuous)', () => {
    // Matches the globs but carries a tag every folder run excludes, and no script names it.
    expect(ciPath({ name: '12-zz-orphan', tags: ['camera', 'tour'] }, config, ci)).toBeNull();
    // Outside the globs (like 20-ipad) and not named anywhere.
    expect(ciPath({ name: '29-zz-orphan', tags: ['core'] }, config, ci)).toBeNull();
    // The same flow is found once a script names it.
    expect(ciPath({ name: '29-zz-orphan', tags: [] }, config, { ...ci, code: `${ci.code}\nmaestro test .maestro/29-zz-orphan.yaml` })).not.toBeNull();
    // A name that only appears in a comment does not count.
    expect(parseCi(['# maestro test .maestro/29-zz-orphan.yaml']).code).not.toContain('29-zz-orphan');
  });

  it('sequenceFor follows Maestro (prefix only; error when the first listed flow is missing)', () => {
    expect(sequenceFor(['a', 'b', 'c'], ['a', 'b'])).toEqual(['a', 'b']);
    expect(sequenceFor(['a', 'c'], ['a', 'b', 'c'])).toEqual(['a']);
    expect(sequenceFor(['x'], ['a', 'b'])).toEqual([]);
    expect(sequenceFor(['b'], ['a', 'b'])).toBe('error');
  });

  it('flowsOrder names only flows that exist', () => {
    const names = new Set(flows.map((f) => f.name));
    expect(config.flowsOrder.filter((n) => !names.has(n))).toEqual([]);
  });

  it('every CI folder run is accepted by Maestro, and each exclude-tags run is fully in flowsOrder order', () => {
    expect(ci.runs.length).toBeGreaterThan(0);
    for (const run of ci.runs) {
      const selected = selectedBy(flows, config, run);
      const seq = sequenceFor(selected, config.flowsOrder);
      expect({ run, seq }).not.toEqual({ run, seq: 'error' });
      // A core run (exclude-tags only) runs every flow it selects in the fixed order.
      if (run.include.length === 0) expect([...(seq as string[])].sort()).toEqual([...selected].sort());
    }
  });

  it('a plain local `maestro test .maestro/` runs every listed-eligible flow in order (new flows after)', () => {
    const selected = locallySelected(flows, config);
    const seq = sequenceFor(selected, config.flowsOrder);
    expect(seq).not.toBe('error');
    // Flows tagged `new` cannot be listed (the --include-tags new runs would fail), so they run after.
    const notNew = flows.filter((f) => selected.includes(f.name) && !f.tags.includes('new')).map((f) => f.name);
    expect(notNew.filter((n) => !(seq as string[]).includes(n))).toEqual([]);
  });
});
