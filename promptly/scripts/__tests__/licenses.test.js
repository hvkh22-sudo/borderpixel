const { bundlePackages, authorName, fallbackText, licenseId } = require('../licenses');

describe('open-source notices generator', () => {
  it('reads package names and directories from source-map paths, preferring the top-level copy', () => {
    const m = bundlePackages([
      '/node_modules/expo/node_modules/@expo/cli/build/x.js',
      '/node_modules/react/index.js',
      '/node_modules/a/node_modules/react/index.js',
      '/src/app/index.tsx',
    ]);
    expect([...m.entries()].sort()).toEqual([
      ['@expo/cli', 'node_modules/expo/node_modules/@expo/cli'],
      ['react', 'node_modules/react'],
    ]);
  });

  it('keeps names but drops e-mail addresses and URLs from authors', () => {
    expect(authorName('Jane Doe <jane@example.com> (https://example.com)')).toBe('Jane Doe');
    expect(authorName({ name: 'Acme, Inc.' })).toBe('Acme, Inc.');
    expect(authorName(undefined)).toBeNull();
  });

  it('writes a standard MIT text only for MIT packages with a known holder', () => {
    expect(fallbackText('@react-native/js-polyfills', {}, 'MIT')).toMatch(/^MIT License\n\nCopyright \(c\) Meta Platforms/);
    expect(fallbackText('x', { author: 'A B <a@b.c>' }, 'MIT')).toMatch(/Copyright \(c\) A B\n/);
    expect(fallbackText('x', {}, 'MIT')).toBe('');
    expect(fallbackText('x', { author: 'A' }, 'Apache-2.0')).toBe('');
  });

  it('reads old-style license fields', () => {
    expect(licenseId({ license: 'MIT' })).toBe('MIT');
    expect(licenseId({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('MIT OR Apache-2.0');
    expect(licenseId({})).toBe('UNKNOWN');
  });
});
