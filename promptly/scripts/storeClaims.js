/**
 * Store text versus the build: a feature behind a flag that is off in a build profile must not be
 * promised in the store texts submitted with that build (App Review 2.3.1, Play metadata policy).
 *
 *   node scripts/storeClaims.js [profile] [--site]    (exit 1 on a conflict)
 *
 * With no profile it checks every release profile (testflight, play, production: the builds that
 * reach the stores, see scripts/releaseProfiles.js). Name a profile to check only that one.
 *
 * --site also checks the landing pages (every .html page under ../apps/promptly, text only, tags stripped),
 * except the privacy and terms pages: they describe what an optional feature does with data, not a promise.
 *
 * It also checks the headline/subline copy of the launch screenshot manifests (shotTexts), and
 * claims that no build backs at all (proAdvancedOptions: no display or recording option is Pro-gated).
 *
 * Flag defaults are those in src/services/config.ts: burn-in is off unless the profile sets
 * EXPO_PUBLIC_FLAG_BURN_IN=on; the others are on unless set to "off".
 */
const fs = require('fs');
const path = require('path');

const { RELEASE_PROFILES } = require('./releaseProfiles');

const ROOT = path.resolve(__dirname, '..');

/**
 * Flag → env var, default, and the words that promise it in English and Hebrew store copy.
 * `never: true` marks a claim that no build backs, whatever its flags.
 */
const CLAIMS = {
  // "export them as video" (captions in the video) is a burn-in promise too.
  burnIn: { env: 'EXPO_PUBLIC_FLAG_BURN_IN', onByDefault: false, words: /burn(ed|s)?( them| it)?[ -]in|\bas (a )?video\b|צרוב|צריב|כסרטון/i },
  voiceFollow: { env: 'EXPO_PUBLIC_FLAG_VOICE_FOLLOW', onByDefault: true, words: /voice follow|מעקב קולי/i },
  captions: { env: 'EXPO_PUBLIC_FLAG_CAPTIONS', onByDefault: true, words: /caption|כתוביות/i },
  aiStudio: { env: 'EXPO_PUBLIC_FLAG_AI_STUDIO', onByDefault: true, words: /\bAI\b|בינה מלאכותית/ },
  // entitlements.ts never checks 'advancedDisplay' / 'recording4k': nothing behind Pro to advertise.
  proAdvancedOptions: { never: true, words: /advanced (display|recording)|אפשרויות תצוגה והקלטה מתקדמות/i },
};

function flagOn(claim, env) {
  if (claim.never) return false;
  const v = env[claim.env];
  return claim.onByDefault ? v !== 'off' : v === 'on';
}

/** Conflicts for one build profile: [{ flag, file }] where the text promises an off feature. */
function conflicts(profileEnv, texts, extraOff = []) {
  const out = [];
  for (const [flag, claim] of Object.entries(CLAIMS)) {
    const on = flagOn(claim, profileEnv) && !extraOff.includes(flag);
    if (on) continue;
    for (const [file, text] of Object.entries(texts)) if (claim.words.test(text)) out.push({ flag, file });
  }
  return out;
}

function storeTexts() {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.txt') && !p.includes(`${path.sep}testflight${path.sep}`)) files.push(p);
    }
  };
  walk(path.join(ROOT, 'store'));
  return Object.fromEntries(files.map((f) => [path.relative(ROOT, f), fs.readFileSync(f, 'utf8')]));
}

/** Screenshot manifests framed for the launch listing (an AI-build manifest is not among them). */
const LAUNCH_MANIFESTS = ['manifest.json', 'manifest-simulator.json'];

/** The copy drawn onto the launch screenshots: tagline, headlines and sublines (not the notes). */
function shotTexts() {
  const dir = path.join(ROOT, 'scripts', 'store-screenshots');
  const out = {};
  for (const name of LAUNCH_MANIFESTS) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    const parts = [...Object.values(m.tagline ?? {})];
    for (const shot of m.shots ?? []) {
      for (const [k, v] of Object.entries(shot)) if (k !== 'file' && v && typeof v === 'object') parts.push(v.headline ?? '', v.subline ?? '');
    }
    out[path.relative(ROOT, file)] = parts.join('\n');
  }
  return out;
}

/** Visible text of an HTML page: no tags, scripts, styles or comments; entities for spaces decoded. */
function htmlText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ');
}

function siteTexts() {
  const site = path.join(ROOT, '..', 'apps', 'promptly');
  if (!fs.existsSync(site)) return {};
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== 'privacy' && e.name !== 'terms') walk(p);
      } else if (p.endsWith('.html')) files.push(p);
    }
  };
  walk(site);
  return Object.fromEntries(files.map((f) => [path.relative(ROOT, f), htmlText(fs.readFileSync(f, 'utf8'))]));
}

/** Profiles the CLI checks: the one named, or every release profile. */
function cliProfiles(args) {
  const named = args.find((a) => !a.startsWith('--'));
  return named ? [named] : [...RELEASE_PROFILES];
}

module.exports = { cliProfiles, conflicts, flagOn, htmlText, shotTexts, CLAIMS };

if (require.main === module) {
  const args = process.argv.slice(2);
  const withSite = args.includes('--site');
  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  // The AI service is off for launch (AI_ENABLED=false on the server), so AI claims always conflict.
  const texts = { ...storeTexts(), ...shotTexts(), ...(withSite ? siteTexts() : {}) };
  let total = 0;
  for (const profile of cliProfiles(args)) {
    const p = eas.build?.[profile];
    if (!p) {
      console.error(`no build profile "${profile}" in eas.json`);
      process.exit(2);
    }
    const found = conflicts(p.env ?? {}, texts, ['aiStudio']);
    for (const c of found)
      console.log(
        CLAIMS[c.flag].never ? `CONFLICT ${c.flag} is backed by no build but promised in ${c.file}` : `CONFLICT ${c.flag} is off in "${profile}" but promised in ${c.file}`,
      );
    console.log(found.length ? `${found.length} conflict(s) for "${profile}"` : `no conflicts for "${profile}"`);
    total += found.length;
  }
  process.exit(total ? 1 : 0);
}
