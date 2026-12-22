/**
 * promptly-ci.yml skips pushes that change only *.md files or promptly/docs/** (no native or macOS jobs
 * for a docs push), yet its js job's tests and scripts/storeClaims.js read the launch docs and the store
 * texts. promptly-docs-gates.yml runs that part of the js job for exactly those paths, so a docs-only
 * push cannot land a store claim or review-notes text that the js job would reject.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');
const WORKFLOWS = path.join(REPO, '.github', 'workflows');
const load = (name) => yaml.load(fs.readFileSync(path.join(WORKFLOWS, name), 'utf8'));

describe('promptly-docs-gates.yml', () => {
  const file = path.join(WORKFLOWS, 'promptly-docs-gates.yml');

  it('exists', () => {
    expect(fs.existsSync(file)).toBe(true);
  });

  const ci = load('promptly-ci.yml');
  const docs = fs.existsSync(file) ? load('promptly-docs-gates.yml') : { on: {}, jobs: {} };
  const job = Object.values(docs.jobs ?? {})[0] ?? { steps: [] };
  const ciJs = ci.jobs.js;
  const DOC_PATHS = ['promptly/docs/**', 'promptly/store/**', 'promptly/**/*.md'];

  it('runs on pushes to the branches promptly-ci runs on, on pull requests and by hand', () => {
    expect(docs.on.push.branches).toEqual(ci.on.push.branches);
    expect(docs.on).toHaveProperty('pull_request');
    expect(docs.on).toHaveProperty('workflow_dispatch');
  });

  it('covers the docs and store paths promptly-ci skips, and only those (plus itself)', () => {
    for (const trigger of [docs.on.push, docs.on.pull_request]) {
      expect(trigger.paths).toEqual(expect.arrayContaining(DOC_PATHS));
      expect(trigger.paths).toContain('.github/workflows/promptly-docs-gates.yml');
      // Not promptly/** as a whole: code changes go through promptly-ci.
      expect(trigger.paths).not.toContain('promptly/**');
      expect(trigger.paths.filter((p) => p.startsWith('!'))).toEqual([]);
    }
    // These are exactly what promptly-ci leaves out.
    expect(ci.on.push.paths).toEqual(expect.arrayContaining(['!promptly/**/*.md', '!promptly/docs/**']));
  });

  it('keeps promptly-ci least-privilege settings: read-only contents, no secrets, one ubuntu job', () => {
    expect(docs.permissions).toEqual(ci.permissions);
    expect(docs.permissions).toEqual({ contents: 'read' });
    expect(Object.keys(docs.jobs)).toHaveLength(1);
    expect(job['runs-on']).toBe('ubuntu-latest');
    expect(job.permissions).toBeUndefined();
    expect(fs.readFileSync(file, 'utf8')).not.toMatch(/\{\{\s*secrets\./);
  });

  it("sets up like promptly-ci's js job: same pinned actions, Node, npm cache and working directory", () => {
    const uses = (steps) => steps.filter((s) => s.uses).map((s) => s.uses);
    expect(uses(job.steps)).toEqual(uses(ciJs.steps).slice(0, 3));
    const node = (steps) => steps.find((s) => /^actions\/setup-node@/.test(s.uses ?? '')).with;
    expect(node(job.steps)).toEqual(node(ciJs.steps));
    expect(docs.defaults).toEqual(ci.defaults);
    expect(job.steps.map((s) => s.run)).toContain('npm ci');
  });

  it("runs the whole Jest suite and the store-claims check exactly as the js job does", () => {
    const runs = job.steps.map((s) => s.run).filter(Boolean);
    const jest = 'npm test -- --ci --cacheDirectory=.jest-cache';
    expect(runs).toContain(jest);
    expect(ciJs.steps.map((s) => s.run)).toContain(jest);
    // The transform cache only saves time (Jest keys entries by content and config); both jobs use
    // the same step so neither can drift to a different cache path or key.
    const cache = (steps) => steps.find((s) => s.name === 'Jest transform cache');
    expect(cache(job.steps)).toBeDefined();
    expect(cache(job.steps)).toEqual(cache(ciJs.steps));
    expect(cache(job.steps).with.path).toBe('promptly/.jest-cache');
    const claims = (steps) => steps.find((s) => s.name === 'Store claims')?.run;
    expect(claims(job.steps)).toMatch(/node scripts\/storeClaims\.js "\$p" --site/);
    expect(claims(job.steps)).toBe(claims(ciJs.steps));
  });
});

describe('promptly-ci.yml push paths', () => {
  it('include .github/actions/**, which its e2e jobs use (setup-maestro)', () => {
    const ci = load('promptly-ci.yml');
    expect(ci.on.push.paths).toContain('.github/actions/**');
    const text = fs.readFileSync(path.join(WORKFLOWS, 'promptly-ci.yml'), 'utf8');
    expect(text).toMatch(/uses: \.\/\.github\/actions\/setup-maestro/);
  });
});
