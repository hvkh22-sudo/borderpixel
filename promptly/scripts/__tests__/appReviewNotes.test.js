/**
 * B8: the paste-ready App Review notes match the launch build: App Store Connect's 4000-character
 * limit, every quoted UI label exists in the English dictionary, the free Voice Follow allowance is
 * the number the app enforces, and the privacy and Pro statements match what the build does.
 */
const fs = require('fs');
const path = require('path');

const { en } = require('../../src/localization/en');
const { LIMITS } = require('../../src/features/monetization/entitlements');

const ROOT = path.resolve(__dirname, '..', '..');
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'launch', 'app-review-notes.md'), 'utf8');

/** The fenced block under "## Notes". */
function notesBlock(md) {
  const m = /## Notes[^\n]*\n+```\n([\s\S]*?)\n```/.exec(md);
  if (!m) throw new Error('no fenced Notes block under "## Notes"');
  return m[1];
}

function leafStrings(o, out = new Set()) {
  if (typeof o === 'string') out.add(o);
  else if (o && typeof o === 'object') for (const v of Object.values(o)) leafStrings(v, out);
  return out;
}

const notes = notesBlock(doc);
/** The block with its line wrapping undone, for phrase checks. */
const flat = notes.replace(/\s+/g, ' ');
const ui = leafStrings(en);

describe('App Review notes', () => {
  it('fit App Store Connect (at most 4000 characters)', () => {
    expect([...notes].length).toBeLessThanOrEqual(4000);
  });

  it("name the app as the store does, not by its old working name", () => {
    expect(flat).toContain(require('../../app.json').expo.name);
    expect(flat).not.toMatch(/Promptly/i);
  });

  it('say that Voice Follow starts with the recording, not with the camera', () => {
    expect(flat).toMatch(/"Open camera" → tap the red button and read the script aloud/);
  });

  it('quote only UI labels that exist in en.ts', () => {
    const quoted = [...notes.matchAll(/"([^"\n]+)"/g)].map((m) => m[1]);
    expect(quoted.length).toBeGreaterThan(5);
    const missing = quoted.filter((q) => !ui.has(q));
    expect(missing).toEqual([]);
  });

  it('state the free Voice Follow allowance the app enforces', () => {
    const counts = [...flat.matchAll(/(\d+) (?:free )?Voice Follow takes/gi)].map((m) => Number(m[1]));
    expect(counts.length).toBeGreaterThan(0);
    for (const n of counts) expect(n).toBe(LIMITS.freeVoiceFollowSessions);
    expect(flat).not.toMatch(/a few (free )?Voice Follow/i);
  });

  it('say Pro unlocks only unlimited Voice Follow and mention iPad support', () => {
    expect(flat).toMatch(/Pro unlocks only unlimited Voice Follow/);
    expect(flat).toMatch(/iPad/);
  });

  it('describe Delete all my data as the app does: the trial counter and purchase ID are kept', () => {
    expect(flat).not.toMatch(/removes everything/i);
    expect(en.privacy.deleteAllConfirm).toMatch(/keeps the count of your free Voice Follow takes/);
    expect(flat).toMatch(/keeps the count of free Voice Follow takes/);
    expect(flat).toMatch(/anonymous purchase ID/);
  });

  it('make no claim the launch build does not back', () => {
    expect(flat).not.toMatch(/stay(s)? on (the|your) (device|phone)/i); // B9 wording
    expect(flat).not.toMatch(/analytics are off unless|turns? them on/i); // B7: no provider, no toggle
    expect(flat).not.toMatch(/burn(ed|s)?[ -]in|\bAI\b/i); // burn-in and AI are off in store builds
  });

  it('mention the Diagnostics screen that stays reachable in store builds', () => {
    expect(flat).toMatch(/DIAGNOSTICS/);
    expect(flat).toMatch(/unlocks no paid feature/);
  });
});
