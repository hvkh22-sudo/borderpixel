/* B104 startup marker: the fixed line .github/scripts/startup-ios.sh times an iOS cold start against. */
import fs from 'fs';
import path from 'path';

import { STARTUP_MARKER } from '../startupMarker';

function freshModule(): typeof import('../startupMarker') {
  let mod: typeof import('../startupMarker') | undefined;
  jest.isolateModules(() => {
    mod = require('../startupMarker');
  });
  return mod!;
}

describe('logFirstRender', () => {
  let info: jest.SpyInstance;
  beforeEach(() => {
    info = jest.spyOn(console, 'info').mockImplementation(() => {});
  });
  afterEach(() => info.mockRestore());

  it('logs exactly the fixed marker, with nothing else on the line', () => {
    freshModule().logFirstRender();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0]).toEqual(['[startup] first-render']);
  });

  it('logs once per JS runtime, however often the root layout mounts', () => {
    const { logFirstRender } = freshModule();
    logFirstRender();
    logFirstRender();
    logFirstRender();
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('is a constant: no ids, numbers, paths or user data can reach it', () => {
    expect(STARTUP_MARKER).toBe('[startup] first-render');
    expect(STARTUP_MARKER).toMatch(/^\[startup\] [a-z-]+$/);
  });

  it('the root layout logs it from an effect, and the CI script greps the same text', () => {
    const layout = fs.readFileSync(path.join(__dirname, '..', '..', 'app', '_layout.tsx'), 'utf8');
    expect(layout).toMatch(/useEffect\(\(\) => logFirstRender\(\), \[\]\);/);
    const script = fs.readFileSync(path.join(__dirname, '..', '..', '..', '..', '.github', 'scripts', 'startup-ios.sh'), 'utf8');
    expect(script).toContain(`MARKER='${STARTUP_MARKER}'`);
  });
});
