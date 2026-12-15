/* B62 navigation trace: what may reach the system log (route names and a link's first segment only). */
import { describeRoutes, linkSegment, NAV_TRACE_TAG, navTrace } from '../navTrace';

describe('linkSegment', () => {
  it.each([
    ['promptly://export/does-not-exist', 'export'],
    ['promptly:///export/abc', 'export'],
    ['promptly://captions/8f1e-uuid?x=1#y', 'captions'],
    ['PROMPTLY://Take/1', 'take'],
    ['https://example.com/take/123', 'take'],
    ['https://example.com/', 'root'],
    ['promptly://', 'root'],
    ['promptly://my-private-script-title/1', 'other'],
    ['not a url', 'other'],
    [null, 'none'],
    [undefined, 'none'],
  ])('%s -> %s', (url, want) => {
    expect(linkSegment(url)).toBe(want);
  });

  it('never returns an id, a query or any part of an unknown path', () => {
    for (const url of ['promptly://export/secret-id-42', 'promptly://x/secret?token=abc', 'https://h/secret-host-path']) {
      const out = linkSegment(url);
      expect(out).not.toMatch(/secret|42|token|abc|:\/\//);
    }
  });
});

describe('describeRoutes', () => {
  it('lists the root route names in order', () => {
    expect(describeRoutes({ routes: [{ name: 'index' }, { name: 'create' }, { name: 'export/[id]' }] })).toBe('index,create,export/[id]');
  });

  it('never includes params', () => {
    const state = { routes: [{ name: 'export/[id]', params: { id: 'secret-take-id' } }] };
    expect(describeRoutes(state)).toBe('export/[id]');
  });

  // expo-router's root state is a single "__root" route whose own state holds the app's stack
  // (stress run on ebdd4a7 logged only "state __root").
  it('descends through single-route containers to the stack that holds the screens', () => {
    const state = {
      routes: [{ name: '__root', state: { routes: [{ name: 'index' }, { name: 'export/[id]', params: { id: 'x' } }] } }],
    };
    expect(describeRoutes(state)).toBe('index,export/[id]');
    expect(describeRoutes({ routes: [{ name: '__root' }] })).toBe('__root');
  });

  it('says empty for no state', () => {
    expect(describeRoutes(undefined)).toBe('empty');
    expect(describeRoutes({ routes: [] })).toBe('empty');
  });
});

describe('navTrace', () => {
  it('writes one tagged info line', () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => {});
    navTrace('url export');
    expect(info).toHaveBeenCalledWith(`${NAV_TRACE_TAG} url export`);
    info.mockRestore();
  });
});
