/**
 * B76: the server (AI proxy Worker) has a coverage script with floors, and CI runs it in place of
 * the plain test run, so coverage cannot drop below the floors unnoticed. Floors sit a little under
 * the measured coverage of 2026-12-15 (statements 88.9, branches 81.9, functions 89.4, lines 94.4).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('server coverage (B76)', () => {
  const pkg = JSON.parse(read('server/package.json'));

  it('has a test:coverage script on @vitest/coverage-v8 pinned to the vitest version', () => {
    expect(pkg.scripts['test:coverage']).toBe('vitest run --coverage');
    const vitest = pkg.devDependencies.vitest.replace(/^[\^~]/, '');
    expect(pkg.devDependencies['@vitest/coverage-v8']).toBe(vitest);
  });

  it('measures src/ with v8 and fails under the floors', () => {
    const cfg = read('server/vitest.config.ts');
    expect(cfg).toMatch(/provider: 'v8'/);
    expect(cfg).toMatch(/include: \['src\/\*\*'\]/);
    const floors = Object.fromEntries(
      [...cfg.matchAll(/(statements|branches|functions|lines): (\d+)/g)].map((m) => [m[1], Number(m[2])]),
    );
    expect(floors).toEqual({ statements: 85, branches: 78, functions: 85, lines: 90 });
  });

  it('is what the CI Server step runs', () => {
    const ci = fs.readFileSync(path.join(ROOT, '..', '.github', 'workflows', 'promptly-ci.yml'), 'utf8');
    expect(ci).toContain('run: npm ci && npm run typecheck && npm run test:coverage');
  });
});
