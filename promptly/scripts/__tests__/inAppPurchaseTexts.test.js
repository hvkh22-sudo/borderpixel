/* App Store Connect limits for the in-app purchase texts in store/in-app-purchases.md. */
const fs = require('fs');
const path = require('path');

const STORE = path.resolve(__dirname, '../../store');
const page = fs.readFileSync(path.join(STORE, 'in-app-purchases.md'), 'utf8');
const locales = fs.readdirSync(path.join(STORE, 'metadata'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

// One section per "## " heading; a section's text rows start with "| `<locale>`".
const tables = page
  .split(/^## /m)
  .map((section) => {
    const rows = section
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .map((line) => line.split('|').slice(1, -1).map((c) => c.trim()));
    return { title: section.split('\n')[0], rows };
  })
  .filter((t) => t.rows.length > 0);

const localeOf = (row) => /^`([^`]+)`/.exec(row[0])[1];
const length = (s) => [...s].length;

it('has a table for the group and for each of the three products', () => {
  expect(tables.map((t) => t.title)).toEqual(['Subscription group', 'Monthly subscription', 'Yearly subscription', 'Lifetime purchase']);
});

describe.each(tables.map((t) => [t.title, t.rows]))('%s', (title, rows) => {
  it('has every listing language once', () => {
    expect(rows.map(localeOf).sort()).toEqual([...locales].sort());
  });

  it.each(rows.map((r) => [localeOf(r), r]))('%s is within the limits and counted correctly', (_locale, row) => {
    const [, name, nameCount, description, descriptionCount] = row;
    expect(length(name)).toBeGreaterThanOrEqual(2);
    expect(length(name)).toBeLessThanOrEqual(30);
    expect(Number(nameCount)).toBe(length(name));
    // The group has a display name only.
    if (title === 'Subscription group') return;
    expect(length(description)).toBeGreaterThan(0);
    expect(length(description)).toBeLessThanOrEqual(45);
    expect(Number(descriptionCount)).toBe(length(description));
  });
});
