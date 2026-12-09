import { describe, expect, it } from 'vitest';

import { aiGate } from '../src/gate';

describe('AI deploy gate', () => {
  it('is closed while AI is off, whatever the integrity mode', () => {
    expect(aiGate({ AI_ENABLED: 'false', INTEGRITY_MODE: 'enforce' })).toEqual({ open: false, status: 503, error: 'temporarily_unavailable' });
    expect(aiGate({})).toMatchObject({ open: false, error: 'temporarily_unavailable' });
  });

  it('stays closed when AI is on but integrity is only reported or off', () => {
    for (const INTEGRITY_MODE of [undefined, 'report', 'off', ' Report ']) {
      expect(aiGate({ AI_ENABLED: 'true', INTEGRITY_MODE })).toEqual({ open: false, status: 503, error: 'integrity_not_enforced' });
    }
  });

  it('opens with AI on and integrity enforced (a typo in the mode also counts as enforce)', () => {
    expect(aiGate({ AI_ENABLED: 'true', INTEGRITY_MODE: 'enforce' })).toEqual({ open: true });
    expect(aiGate({ AI_ENABLED: 'true', INTEGRITY_MODE: 'enforced' })).toEqual({ open: true });
  });

  it('opens without enforcement only with the explicit testing override', () => {
    expect(aiGate({ AI_ENABLED: 'true', INTEGRITY_MODE: 'report', AI_ALLOW_UNENFORCED: 'true' })).toEqual({ open: true });
    expect(aiGate({ AI_ENABLED: 'true', INTEGRITY_MODE: 'report', AI_ALLOW_UNENFORCED: 'yes' })).toMatchObject({ open: false });
  });
});
