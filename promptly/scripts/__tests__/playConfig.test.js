const { applyPlayConfig } = require('../playConfig');

const eas = { build: {}, submit: { play: { android: { track: 'internal', releaseStatus: 'draft' } } } };

describe('playConfig', () => {
  it('adds the key path to the play submit profile without dropping track or status', () => {
    const out = applyPlayConfig(eas, '/tmp/key.json');
    expect(out.submit.play.android).toEqual({ track: 'internal', releaseStatus: 'draft', serviceAccountKeyPath: '/tmp/key.json' });
  });

  it('changes nothing for a build without an upload', () => {
    expect(applyPlayConfig(eas)).toEqual(eas);
  });
});
