/**
 * macOS runners run `bash` scripts with Apple's bash 3.2. Its parser finds the end of a command
 * substitution `$( ... )` by counting parentheses, so a `case` arm written as `pattern)` inside
 * `$( ... )` closes the substitution early and the whole script fails with
 * "syntax error near unexpected token `;;'" (promptly-ci run 49341426858, ios-build, select-xcode.sh).
 * Bash 4+ on Linux parses it fine, so the other Jest tests that run these scripts cannot see it.
 *
 * This test reproduces bash 3.2's paren counting: for every `$(` it finds where bash 3.2 would end
 * the substitution and checks that every `case` inside that span also has its `esac` there. The fix
 * for a flagged line is the optional leading parenthesis, `(pattern)`, or moving the loop into a
 * function outside `$( ... )`.
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const REPO = path.resolve(__dirname, '..', '..', '..');

/** Returns the spans `$( ... )` as bash 3.2 delimits them: naive paren counting, quotes and comments skipped. */
function bash32Substitutions(text) {
  const spans = [];
  for (let start = text.indexOf('$('); start !== -1; start = text.indexOf('$(', start + 2)) {
    let depth = 1;
    let i = start + 2;
    let quote = null;
    for (; i < text.length && depth > 0; i++) {
      const c = text[i];
      if (quote) {
        if (c === '\\' && quote === '"') i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '\\') i++;
      else if (c === "'" || c === '"') quote = c;
      else if (c === '#' && /[\s;(|&]/.test(text[i - 1] ?? '\n')) {
        const nl = text.indexOf('\n', i);
        i = nl === -1 ? text.length : nl - 1;
      } else if (c === '(') depth++;
      else if (c === ')') depth--;
    }
    spans.push({ start, end: i, body: text.slice(start + 2, i - 1) });
  }
  return spans;
}

const words = (body, word) => (body.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""').match(new RegExp(`(^|[\\s;(|&])${word}(?=[\\s;)]|$)`, 'g')) ?? []).length;

/** Problems: a `$(` whose bash 3.2 span holds a `case` without its `esac`. */
function bash32Problems(text) {
  return bash32Substitutions(text)
    .filter(({ body }) => words(body, 'case') !== words(body, 'esac'))
    .map(({ start }) => {
      const line = text.slice(0, start).split('\n').length;
      return `line ${line}: ${text.split('\n')[line - 1].trim()}`;
    });
}

describe('bash 3.2 checker', () => {
  it('flags a bare case arm inside $( ... ), the select-xcode.sh failure', () => {
    const bad = 'PICK=$(for v in a b; do\n  case "$v" in *[!0-9.]* | *.) continue ;; esac\n  echo "$v"\ndone | tail -n 1)\n';
    expect(bash32Problems(bad)).toEqual(['line 1: PICK=$(for v in a b; do']);
  });

  it('accepts the leading-parenthesis form and case outside $( ... )', () => {
    expect(bash32Problems('X=$(case "$v" in (*.) echo y ;; esac)\n')).toEqual([]);
    expect(bash32Problems('case "$v" in *.) echo y ;; esac\nY=$(echo "a)b" \'c)\' | tr a b)\n')).toEqual([]);
    expect(bash32Problems('N=$(( 1 + (2 * 3) ))\nZ=$(echo hi # a comment with a )\n)\n')).toEqual([]);
  });
});

describe('scripts that macOS jobs run parse under bash 3.2', () => {
  const shellFiles = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.git')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.sh')) shellFiles.push(p);
    }
  };
  walk(path.join(REPO, '.github'));
  walk(path.join(REPO, 'promptly', 'scripts'));
  walk(path.join(REPO, 'promptly', '.maestro'));

  it('finds the scripts', () => {
    expect(shellFiles.map((f) => path.relative(REPO, f))).toContain('.github/scripts/select-xcode.sh');
  });

  it.each(shellFiles.map((f) => [path.relative(REPO, f), f]))('%s', (_rel, file) => {
    expect(bash32Problems(fs.readFileSync(file, 'utf8'))).toEqual([]);
  });

  const workflowDir = path.join(REPO, '.github', 'workflows');
  const runBlocks = [];
  for (const name of fs.readdirSync(workflowDir).filter((n) => n.endsWith('.yml'))) {
    const wf = yaml.load(fs.readFileSync(path.join(workflowDir, name), 'utf8'));
    for (const [jobName, job] of Object.entries(wf.jobs ?? {})) {
      (job.steps ?? []).forEach((s, i) => s.run && runBlocks.push([`${name} ${jobName} step ${i + 1} (${s.name ?? 'unnamed'})`, s.run]));
    }
  }
  for (const file of fs.readdirSync(path.join(REPO, '.github', 'actions'))) {
    const action = path.join(REPO, '.github', 'actions', file, 'action.yml');
    if (!fs.existsSync(action)) continue;
    (yaml.load(fs.readFileSync(action, 'utf8')).runs?.steps ?? []).forEach((s, i) => s.run && runBlocks.push([`actions/${file} step ${i + 1}`, s.run]));
  }

  it.each(runBlocks)('workflow run block: %s', (_label, run) => {
    expect(bash32Problems(run)).toEqual([]);
  });
});
