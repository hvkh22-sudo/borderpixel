import { VoiceFollowController } from '../voiceFollowController';

const SCRIPT = 'Write your script before you hit record. Then read it out loud once. Keep your takes short.';

describe('VoiceFollowController', () => {
  it('moves through statuses while speaking, pausing and finishing', () => {
    const c = new VoiceFollowController(SCRIPT, { silenceAfterMs: 1000, lostAfterMs: 3000 });
    const statuses: string[] = [];
    c.subscribe((s) => statuses.push(s.status));
    c.markStarting();
    c.markStarted(0);
    c.handleResult({ transcript: 'write your script', isFinal: false }, 100);
    expect(c.snapshot()).toMatchObject({ status: 'speaking', cursor: 2 });
    c.tick(1200);
    expect(c.snapshot().status).toBe('listening');
    c.handleResult({ transcript: 'write your script before you hit record', isFinal: true }, 2000);
    c.handleResult({ transcript: 'then read it out loud once keep your takes short', isFinal: true }, 3000);
    expect(c.snapshot().status).toBe('finished');
    expect(statuses).toContain('starting');
  });

  it('reports lost when speech does not match the script', () => {
    const c = new VoiceFollowController(SCRIPT, { silenceAfterMs: 2000, lostAfterMs: 1500 });
    c.markStarted(0);
    c.handleResult({ transcript: 'write your script', isFinal: false }, 100);
    for (let t = 600; t <= 2000; t += 500) {
      c.handleResult({ transcript: `unrelated banter number ${t}`, isFinal: false }, t);
      c.tick(t);
    }
    expect(c.snapshot().status).toBe('lost');
    // User taps "Then" to resync.
    c.resyncToChar(SCRIPT.indexOf('Then'), 2100);
    // "Then" itself has not been read yet: the cursor sits on the word before it.
    expect(c.snapshot()).toMatchObject({ status: 'listening', cursor: 6 });
  });

  it('stays lost through off-script partial results instead of flipping back to speaking', () => {
    const c = new VoiceFollowController(SCRIPT, { silenceAfterMs: 2000, lostAfterMs: 1500 });
    c.markStarted(0);
    c.handleResult({ transcript: 'write your script', isFinal: false }, 100);
    const statuses: string[] = [];
    c.subscribe((s) => statuses.push(s.status));
    for (let t = 250; t <= 4000; t += 250) {
      c.handleResult({ transcript: `unrelated banter number ${t}`, isFinal: false }, t);
      c.tick(t);
    }
    const firstLost = statuses.indexOf('lost');
    expect(firstLost).toBeGreaterThan(-1);
    // Once lost, every later status is still 'lost': no lost/speaking flapping for the caption and announcer.
    expect(statuses.slice(firstLost).every((s) => s === 'lost')).toBe(true);
    // Reading the script again leaves 'lost'.
    c.handleResult({ transcript: 'before you hit record', isFinal: false }, 4100);
    expect(c.snapshot().status).toBe('speaking');
  });

  it('keeps a tap/restart even though the recognizer still holds the words said before it', () => {
    const words = SCRIPT.split(/\s+/);
    const c = new VoiceFollowController(SCRIPT);
    c.markStarted(0);
    // One cumulative transcript (iOS < 18, or mid-segment on Android) read up to word 8.
    let said = words.slice(0, 9).join(' ');
    for (let i = 1; i <= 9; i++) c.handleResult({ transcript: words.slice(0, i).join(' '), isFinal: false }, i * 100);
    const before = c.snapshot().cursor;
    expect(before).toBeGreaterThan(4);
    c.resyncToChar(0, 1000); // Restart from the top
    expect(c.snapshot().cursor).toBe(-1);
    said = `${said} ${words[0]}`;
    c.handleResult({ transcript: said, isFinal: false }, 1100);
    expect(c.snapshot().cursor).toBeLessThan(before);
    expect(c.snapshot().cursor).toBeLessThanOrEqual(0);
  });

  it('marks a confirmed jump over a skipped section so pace learning can leave it out', () => {
    const words = SCRIPT.split(/\s+/);
    const c = new VoiceFollowController(SCRIPT);
    c.markStarted(0);
    c.handleResult({ transcript: words.slice(0, 3).join(' '), isFinal: true }, 100);
    expect(c.snapshot()).toMatchObject({ cursor: 2, jumped: false });
    // Skips "before you hit record. Then read it out loud once."
    const skipTo = words.indexOf('Keep');
    for (let i = skipTo + 1; i <= words.length; i++) c.handleResult({ transcript: words.slice(skipTo, i).join(' '), isFinal: false }, 200 + i);
    expect(c.snapshot().cursor).toBe(words.length - 1);
    expect(c.snapshot().jumped).toBe(true);
    c.resyncToChar(0, 1000);
    expect(c.snapshot().jumped).toBe(false);
  });

  it('does not flash "lost" when speech resumes after a pause', () => {
    const c = new VoiceFollowController(SCRIPT, { silenceAfterMs: 2000, lostAfterMs: 5000 });
    c.markStarted(0);
    c.handleResult({ transcript: 'write your script', isFinal: false }, 100);
    for (let t = 500; t <= 8000; t += 500) c.tick(t);
    expect(c.snapshot().status).toBe('listening');
    c.handleResult({ transcript: 'uh', isFinal: false }, 8100);
    c.tick(8200);
    expect(c.snapshot().status).not.toBe('lost');
  });

  it('preserves position on error', () => {
    const c = new VoiceFollowController(SCRIPT);
    c.markStarted(0);
    c.handleResult({ transcript: 'write your script before', isFinal: false }, 100);
    c.handleError('audio-capture');
    expect(c.snapshot()).toMatchObject({ status: 'error', cursor: 3, error: 'audio-capture' });
  });
});

describe('VoiceFollowController after stop', () => {
  it('ignores a final result and errors delivered after stop()', () => {
    const c = new VoiceFollowController(SCRIPT);
    c.markStarted(0);
    c.handleResult({ transcript: 'write your script', isFinal: false }, 100);
    c.stop();
    const before = c.snapshot();
    c.handleResult({ transcript: 'write your script before you hit record then read it out loud once keep your takes short', isFinal: true }, 200);
    c.handleError('network');
    expect(c.snapshot()).toEqual(before);
    expect(c.snapshot().status).toBe('idle');
  });
});

describe('VoiceFollowController after a wrong jump to the last line', () => {
  it('leaves "finished" when the speaker carries on reading the body', () => {
    // About 170 words of body, then the closing line the speaker ad-libs early.
    const script = `Hey everyone, welcome back. Today we are going to talk about the morning routine that finally
helped me get my editing done before lunch. It took me almost a year of trial and error, so I hope
this saves you some time. The first thing I do is leave my phone in another room. Not on silent,
not face down, in a different room entirely. The second thing is a short walk around the block
before I open the laptop. Ten minutes outside wakes my brain up far better than coffee does. Third,
I write down the single most important task for the day on a sticky note and put it on the edge of
my screen. If the day goes sideways, at least that one thing gets finished. Fourth, I batch all my
messages into one window after lunch instead of answering them as they arrive. Fifth, I stop working
at the same time every evening, even when I am in the middle of something, because a rested brain
edits faster the next morning. Those five habits changed how much I get done in a week.
Thanks for watching and don't forget to like and subscribe.`;
    const body = script.split(/\s+/);
    const c = new VoiceFollowController(script);
    c.markStarted(0);
    const said: string[] = [];
    let t = 0;
    const say = (w: string) => {
      said.push(w);
      t += 300;
      c.handleResult({ transcript: said.join(' '), isFinal: false }, t);
    };
    body.slice(0, 18).forEach(say);
    expect(c.snapshot().cursor).toBe(17);
    "and don't forget to like and subscribe".split(' ').forEach(say);
    expect(c.snapshot().status).toBe('finished');
    body.slice(18, 30).forEach(say);
    expect(c.snapshot().status).toBe('speaking');
    expect(c.snapshot().cursor).toBeGreaterThanOrEqual(26);
    expect(c.snapshot().cursor).toBeLessThanOrEqual(29);
  });
});

describe('VoiceFollowController with stage directions the speaker does not read', () => {
  /** Says each sentence word by word (partials), with a final result at the end of each, as iOS 18 and Android do at a pause. */
  function readAloud(c: VoiceFollowController, sentences: string[]): number[] {
    const cursors: number[] = [];
    let t = 0;
    for (const sentence of sentences) {
      const words = sentence.split(' ');
      words.forEach((_, k) => {
        t += 300;
        c.handleResult({ transcript: words.slice(0, k + 1).join(' '), isFinal: k === words.length - 1 }, t);
        cursors.push(c.snapshot().cursor);
      });
    }
    return cursors;
  }

  it('follows short lines past (parenthetical) directions', () => {
    const script =
      'Welcome back. (smile) (lean in) Today: three tips. (hold up three fingers) (beat) First tip: light. (point at the window) Second: sound. (tap the mic) Third: script.';
    const c = new VoiceFollowController(script);
    c.markStarted(0);
    readAloud(c, ['welcome back', 'today three tips', 'first tip light', 'second sound', 'third script']);
    expect(c.snapshot().cursor).toBe(c.aligner.wordCount - 1);
    expect(c.snapshot().status).toBe('finished');
  });

  it('follows a shot list whose [SHOT …] lines are not read', () => {
    const script = `[SHOT 1: wide shot, smile] Hi, I'm Dana.
[SHOT 2: cut to the screen recording] This is how I plan a week of videos.
[SHOT 3: close-up on the notebook] One page, four columns.
[SHOT 4: back to the wide shot, smile] Link in bio.`;
    const c = new VoiceFollowController(script);
    c.markStarted(0);
    readAloud(c, ["hi i'm dana", 'this is how i plan a week of videos', 'one page four columns', 'link in bio']);
    expect(c.snapshot().cursor).toBe(c.aligner.wordCount - 1);
    expect(c.snapshot().status).toBe('finished');
  });

  it('follows past a link that is not read out, and finishes on a closing direction', () => {
    const script = 'Grab the free checklist at https://example.com/checklists/morning-routine-2026?ref=bio today. Then come back and tell me. (wave)';
    const c = new VoiceFollowController(script);
    c.markStarted(0);
    readAloud(c, ['grab the free checklist at', 'today', 'then come back and tell me']);
    expect(c.aligner.tokens[c.snapshot().cursor]!.norm).toBe('me');
    expect(c.snapshot().status).toBe('finished');
  });

  it('still follows a parenthetical word by word when the speaker reads it', () => {
    const script = 'The app (which is free) works great on every phone.';
    const c = new VoiceFollowController(script);
    c.markStarted(0);
    const cursors = readAloud(c, ['the app which is free works great on every phone']);
    expect(cursors).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('follows a direction skipped in the middle of an utterance, without a pause', () => {
    const script = 'Hi, I am Dana. [SHOT 2: cut to the screen recording] This is how I plan my week.';
    const c = new VoiceFollowController(script);
    c.markStarted(0);
    const cursors = readAloud(c, ['hi i am dana this is how i plan my week']);
    const at = (w: string) => c.aligner.tokens.findIndex((tk) => tk.norm === w);
    // "this" is reached as soon as it is said, not one word late.
    expect(cursors[4]).toBe(at('this'));
    expect(c.snapshot().cursor).toBe(c.aligner.wordCount - 1);
  });
});

describe('VoiceFollowController with one final result per sentence', () => {
  const STORY =
    'Last year I lost my job and my savings. I had no plan and no idea what to do. I started a small bakery in my kitchen. ' +
    'Every morning I baked bread for my neighbors. They told their friends about the bread. Today the bakery has twelve employees. ' +
    'We ship cakes all over the country. Thank you for listening to my story.';

  it('keeps following after a skipped sentence instead of holding for the rest of the take', () => {
    const c = new VoiceFollowController(STORY, { silenceAfterMs: 10000, lostAfterMs: 5000 });
    const statuses: string[] = [];
    c.subscribe((s) => statuses.push(s.status));
    c.markStarted(0);
    const sentences = STORY.split(/(?<=\.)\s+/).map((s) => s.replace(/[.,]/g, '').toLowerCase());
    const cursors: number[] = [];
    let t = 0;
    // Sentence 3 is skipped; one final result every 2.5 s.
    for (const i of [0, 1, 3, 4, 5, 6, 7]) {
      t += 2500;
      c.handleResult({ transcript: sentences[i]!, isFinal: true }, t);
      c.tick(t + 100);
      cursors.push(c.snapshot().cursor);
    }
    expect(cursors).toEqual([8, 18, 18, 41, 47, 54, 61]);
    expect(statuses).not.toContain('lost');
    expect(c.snapshot().status).toBe('finished');
  });
});
