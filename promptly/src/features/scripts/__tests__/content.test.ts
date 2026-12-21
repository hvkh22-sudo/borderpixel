import { hasUserContent, isAutoTitle } from '../content';

describe('isAutoTitle', () => {
  it('treats empty, any language\'s untitled text and the derived first line as automatic', () => {
    expect(isAutoTitle('', '')).toBe(true);
    expect(isAutoTitle('Untitled script', '')).toBe(true);
    expect(isAutoTitle('תסריט ללא שם', '')).toBe(true);
    expect(isAutoTitle('Hello there.', 'Hello there.\nMore text')).toBe(true);
  });

  it('treats anything else as typed', () => {
    expect(isAutoTitle('Launch day', '')).toBe(false);
    expect(isAutoTitle('Untitled', '')).toBe(false);
    expect(isAutoTitle('Launch day', 'Hello there.')).toBe(false);
  });
});

describe('hasUserContent', () => {
  it('is false for a blank script with an automatic title', () => {
    expect(hasUserContent({ title: 'Untitled script', body: '' })).toBe(false);
    expect(hasUserContent({ title: '', body: '  \n\t' })).toBe(false);
  });

  it('is true with a non-blank body or a typed title', () => {
    expect(hasUserContent({ title: 'Untitled script', body: 'Hi' })).toBe(true);
    expect(hasUserContent({ title: 'Launch day', body: '' })).toBe(true);
  });
});
