/**
 * Store text versus the build: a feature behind a flag that is off in a build profile must not be
 * promised in the store texts submitted with that build (App Review 2.3.1, Play metadata policy).
 *
 *   node scripts/storeClaims.js [profile] [--site]    (exit 1 on a conflict)
 *
 * With no profile it checks every release profile (testflight, play, production: the builds that
 * reach the stores, see scripts/releaseProfiles.js). Name a profile to check only that one.
 *
 * Texts: every .txt under store/ (store/testflight only for the testflight profile), the paste-ready App
 * Review notes, the es/pt/fr/de/ar listing drafts (docs/launch), the launch screenshot copy, and with
 * --site the landing pages. Names, subtitles and keywords are also checked for trademarks and "AI"
 * (guideline 2.3.7, metadataProblems), whatever the profile.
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
 * Flag → env var, default, and the words that promise it in store copy: English, Hebrew, Spanish,
 * Portuguese, French, German and Arabic (the app's seven languages; terms as in src/localization).
 * `never: true` marks a claim that no build backs, whatever its flags.
 */
const CLAIMS = {
  // "export them as video" (captions in the video) is a burn-in promise too. The es/pt/fr/de/ar words
  // cover the app's own terms (incrustar / incrustación, embutir, incruster / incrustation, einbrennen,
  // طبع التسميات) in every form; "incrust" has no ending because JS \b fails after "é".
  burnIn: {
    env: 'EXPO_PUBLIC_FLAG_BURN_IN',
    onByDefault: false,
    words:
      /burn(ed|s)?( them| it)?[ -]in|\bas (a )?video\b|צרוב|צריב|כסרטון|incrust|quemad[oa]s?|embut(id[ao]s?|ir)|queimad[ao]s?|eingebrannt|einbrenn|محروق|حرق|مدمج(ة)? في الفيديو|(ي|ت)?طبع (ال)?تسميات|طباعة (ال)?تسميات|مطبوعة على الفيديو/i,
  },
  voiceFollow: {
    env: 'EXPO_PUBLIC_FLAG_VOICE_FOLLOW',
    onByDefault: true,
    words: /voice follow|מעקב קולי|seguimiento de voz|rolagem por voz|suivi vocal|stimm-tracking|المتابعة الصوتية/i,
  },
  captions: {
    env: 'EXPO_PUBLIC_FLAG_CAPTIONS',
    onByDefault: true,
    words: /caption|כתוביות|subt[ií]tulo|legenda|sous-titr|untertitel|تسمي(ة|ات) (ال)?توضيحية/i,
  },
  // Case-sensitive: "AI", "IA" and "KI" are the abbreviations; "ia" or "ki" inside a word are not.
  aiStudio: {
    env: 'EXPO_PUBLIC_FLAG_AI_STUDIO',
    onByDefault: true,
    words: /\bAI\b|\bIA\b|\bKI\b|\b[lL]['’]IA\b|בינה מלאכותית|[Ii]nteligencia artificial|[Ii]ntelig[êe]ncia artificial|[Ii]ntelligence artificielle|[Kk]ünstliche[rn]? Intelligenz|الذكاء الاصطناعي/,
  },
  // entitlements.ts never checks 'advancedDisplay' / 'recording4k': nothing behind Pro to advertise.
  proAdvancedOptions: {
    never: true,
    words: /advanced (display|recording)|אפשרויות תצוגה והקלטה מתקדמות|opciones avanzadas de (pantalla|grabación)|opções avançadas de (exibição|gravação)|options avancées d['’](affichage|enregistrement)|erweiterte (Anzeige|Aufnahme)|خيارات (عرض|تسجيل) متقدمة/i,
  },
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
      else if (p.endsWith('.txt')) files.push(p);
    }
  };
  walk(path.join(ROOT, 'store'));
  return Object.fromEntries(files.map((f) => [path.relative(ROOT, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')]));
}

/** The paste-ready block of docs/launch/app-review-notes.md (the fenced block under "## Notes"). */
function reviewNotesText(md) {
  const m = /## Notes[^\n]*\n+```\n([\s\S]*?)\n```/.exec(md);
  return m ? m[1] : '';
}

/**
 * The language sections of docs/launch/store-listing-localized-draft.md, as "<file>#<language>":
 * everything after the first "---" rule, split at the next rules. The status notes above it name
 * what the launch build leaves out ("no AI Script Studio"), which is not a promise.
 */
function localizedDraftTexts(md, file) {
  const out = {};
  for (const part of md.split(/^---$/m).slice(1)) {
    const heading = /^## (\S+)/m.exec(part);
    if (heading) out[`${file}#${heading[1]}`] = part;
  }
  return out;
}

const REVIEW_NOTES = 'docs/launch/app-review-notes.md';
const LOCALIZED_DRAFT = 'docs/launch/store-listing-localized-draft.md';

/** The App Review notes and the es/pt/fr/de/ar listing drafts. */
function docTexts() {
  const read = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : '');
  const notes = reviewNotesText(read(REVIEW_NOTES));
  return { ...(notes ? { [`${REVIEW_NOTES}#notes`]: notes } : {}), ...localizedDraftTexts(read(LOCALIZED_DRAFT), LOCALIZED_DRAFT) };
}

/** TestFlight's "What to Test" ships with the testflight build only; every other text with every profile. */
function textsForProfile(texts, profile) {
  return Object.fromEntries(Object.entries(texts).filter(([file]) => !file.startsWith('store/testflight/') || profile === 'testflight'));
}

/**
 * Guideline 2.3.7: "don't try to pack any of your metadata with trademarked terms, popular app names
 * ... just to game the system". Names, subtitles, keywords and Play titles and short descriptions
 * must not carry a third-party trademark, nor "AI" while the AI service ships off. Generic words such
 * as "reels" and "shorts" stay allowed. Descriptions may name a platform in a sentence.
 */
const SHORT_FIELDS = /(^|\/)(name|subtitle|keywords|title|short_description)\.txt$/;
const TRADEMARKS = /\b(tiktok|instagram|youtube|snapchat|facebook|whatsapp|capcut|threads)\b|טיקטוק|אינסטגרם|יוטיוב|סנאפצ'ט|פייסבוק|וואטסאפ|تيك ?توك|إنستغرام|يوتيوب/giu;
const AI_WORD = /\b(ai|ia|ki)\b|בינה מלאכותית|الذكاء الاصطناعي/giu;

/** [{ rule: 'trademark' | 'ai', file, word }] for the short metadata fields. */
function metadataProblems(texts) {
  const out = [];
  for (const [file, text] of Object.entries(texts)) {
    if (!SHORT_FIELDS.test(file)) continue;
    for (const m of text.matchAll(TRADEMARKS)) out.push({ rule: 'trademark', file, word: m[0] });
    for (const m of text.matchAll(AI_WORD)) out.push({ rule: 'ai', file, word: m[0] });
  }
  return out;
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
      for (const [k, v] of Object.entries(shot)) if (k !== 'file' && v && typeof v === 'object') parts.push(v.headline ?? '', v.subline ?? '', v.sublinePlay ?? '');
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

module.exports = { cliProfiles, conflicts, flagOn, htmlText, shotTexts, reviewNotesText, localizedDraftTexts, textsForProfile, metadataProblems, storeTexts, docTexts, CLAIMS };

if (require.main === module) {
  const args = process.argv.slice(2);
  const withSite = args.includes('--site');
  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
  // The AI service is off for launch (AI_ENABLED=false on the server), so AI claims always conflict.
  const texts = { ...storeTexts(), ...docTexts(), ...shotTexts(), ...(withSite ? siteTexts() : {}) };
  let total = 0;
  for (const profile of cliProfiles(args)) {
    const p = eas.build?.[profile];
    if (!p) {
      console.error(`no build profile "${profile}" in eas.json`);
      process.exit(2);
    }
    const found = conflicts(p.env ?? {}, textsForProfile(texts, profile), ['aiStudio']);
    for (const c of found)
      console.log(
        CLAIMS[c.flag].never ? `CONFLICT ${c.flag} is backed by no build but promised in ${c.file}` : `CONFLICT ${c.flag} is off in "${profile}" but promised in ${c.file}`,
      );
    console.log(found.length ? `${found.length} conflict(s) for "${profile}"` : `no conflicts for "${profile}"`);
    total += found.length;
  }
  // Not tied to a profile: the same metadata goes with every build.
  const meta = metadataProblems(texts);
  for (const m of meta)
    console.log(m.rule === 'trademark' ? `CONFLICT trademark "${m.word}" in ${m.file} (guideline 2.3.7)` : `CONFLICT "${m.word}" in ${m.file} while the AI service ships off`);
  total += meta.length;
  process.exit(total ? 1 : 0);
}
