/**
 * Android shows an English "OK" on every Alert.alert(...) that passes no buttons array
 * (react-native's Alert.js falls back to defaultPositiveText 'OK'); iOS localizes its own default.
 * So every Alert.alert in src/ must pass its buttons (title, message, buttons): one-button notices
 * go through notify() in src/components/notify.ts, whose button is t('common.ok').
 * Plain source scan: string literals and comments are skipped, brackets are matched.
 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.resolve(__dirname, '..');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' || e.name === 'node_modules' ? [] : walk(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/** Number of top-level arguments of the call whose `(` is at `open`; a trailing comma adds none. */
export function countArgs(src: string, open: number): number {
  let depth = 0;
  let args = 0;
  let sawToken = false;
  for (let i = open; i < src.length; i++) {
    const c = src[i]!;
    if (c === '/' && src[i + 1] === '/') {
      i = src.indexOf('\n', i);
      if (i < 0) break;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i + 2) + 1;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      // Skip the literal (template expressions are treated as part of it: no Alert.alert args there).
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
      if (depth === 1) sawToken = true;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      depth++;
      if (depth > 1) sawToken = true;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) return args + (sawToken ? 1 : 0);
      continue;
    }
    if (depth === 1 && c === ',') {
      args++;
      sawToken = false;
      continue;
    }
    if (depth === 1 && !/\s/.test(c)) sawToken = true;
  }
  throw new Error('unbalanced call');
}

/** Blanks out comments (keeping line breaks), so an Alert.alert mentioned in a doc comment is not a call. */
export function stripComments(src: string): string {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      for (; j < src.length && src[j] !== c; j++) if (src[j] === '\\') j++;
      out += src.slice(i, j + 1);
      i = j;
      continue;
    }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const end = src[i + 1] === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2) + 2;
      const stop = end <= 0 ? src.length : end;
      out += src.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
      continue;
    }
    out += c;
  }
  return out;
}

function shortAlertCalls(file: string): string[] {
  const src = stripComments(fs.readFileSync(file, 'utf8'));
  const out: string[] = [];
  for (const m of src.matchAll(/\bAlert\s*\.\s*alert\s*\(/g)) {
    const open = m.index! + m[0].length - 1;
    const n = countArgs(src, open);
    if (n < 3) {
      const line = src.slice(0, m.index).split('\n').length;
      out.push(`${path.relative(SRC, file)}:${line} (${n} argument${n === 1 ? '' : 's'})`);
    }
  }
  return out;
}

describe('countArgs', () => {
  const count = (s: string) => countArgs(s, s.indexOf('('));
  it('counts top-level arguments only', () => {
    expect(count("f(t('a'))")).toBe(1);
    expect(count("f(t('a'), t('b', { n: 1, m: 2 }))")).toBe(2);
    expect(count("f(a, undefined, [{ text: 'x' }, { text: 'y' }])")).toBe(3);
    expect(count('f()')).toBe(0);
  });
  it('ignores commas and brackets in strings and comments, and a trailing comma', () => {
    expect(count("f('a, b) c', \"d,(\", `e, ${'f'}`)")).toBe(3);
    expect(count('f(\n  a, // x, y)\n  /* z, ) */ b,\n)')).toBe(2);
    expect(count('f(cond ? t(\'a\') : t(\'b\'),\n)')).toBe(1);
  });
});

describe('stripComments', () => {
  it('blanks comments but keeps strings and line numbers', () => {
    const src = "/** Alert.alert(x) */\nconst a = '// not a comment'; // Alert.alert(y)\nAlert.alert(a, b, c);";
    const out = stripComments(src);
    expect(out.split('\n')).toHaveLength(3);
    expect(out.match(/Alert\.alert\(/g)).toHaveLength(1);
    expect(out).toContain("'// not a comment'");
  });
});

describe('every Alert.alert in src passes its buttons (no English "OK" on Android)', () => {
  it('has no Alert.alert call with fewer than 3 arguments', () => {
    const offenders = walk(SRC).flatMap(shortAlertCalls);
    expect(offenders).toEqual([]);
  });
});
