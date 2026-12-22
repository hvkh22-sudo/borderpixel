/**
 * docs/testing/test-plan.md is the device test list; docs, the backlog and QUALITY_CHECKLIST.md cite its
 * rows by ID (e.g. "device check PRIV-01"). Two rows with one ID make such a citation ambiguous, which
 * happened once (A11Y-01, round 41). Every row ID must be unique and well formed.
 */
const fs = require('fs');
const path = require('path');

const PLAN = path.join(__dirname, '..', '..', 'docs', 'testing', 'test-plan.md');

describe('test-plan.md row IDs', () => {
  const rows = fs
    .readFileSync(PLAN, 'utf8')
    .split('\n')
    .filter((l) => /^\|\s*[A-Z][A-Z0-9]*-\d+\s*\|/.test(l));
  const ids = rows.map((l) => l.split('|')[1].trim());

  it('finds the device checks', () => {
    expect(ids.length).toBeGreaterThan(20);
  });

  it('gives every row its own ID', () => {
    const seen = new Map();
    for (const id of ids) seen.set(id, (seen.get(id) ?? 0) + 1);
    expect([...seen].filter(([, n]) => n > 1).map(([id]) => id)).toEqual([]);
  });
});
