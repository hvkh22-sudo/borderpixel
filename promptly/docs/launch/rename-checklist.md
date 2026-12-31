# Rename checklist

**Renamed again on 2026-12-31: the app is named Camfident** (`DECISIONS.md` D16). `rename.js` only starts from
"Promptly", so this one was a plain replacement of "Verbelo"/"verbelo" in every tracked file except the
history in the planning docs; the two images were redrawn with their scripts.

**Done on 2026-12-27: the app is named Verbelo** (`DECISIONS.md` D14). The rest of this page is how the
rename was made, kept for the case that a store refuses the name before submission. Since then the
visible name in the files is no longer "Promptly", so "Promptly" below means the name at that time.

"Promptly" is a working name. The name can change until the app is submitted for review. The bundle id
and the Android package are decided and permanent: `com.borderpixel.teleprompter` (founder, 2026-12-27,
`DECISIONS.md` D13). No store lets an app change them after the first upload, and the rename keeps them.

**The first TestFlight build does not have to wait for the name.** The id carries no name (iPhone users
never see it), and the app record in App Store Connect can carry a temporary name until submission.

## Before running it
- The name: letters, digits, spaces, dots and hyphens, 1-29 characters, at least one
  Latin letter, no apostrophe. The Xcode project is the name without spaces and punctuation
  ("Ready Take" builds `ReadyTake.app`); the script prints it.
- Check trademark and store availability first.
- A long name can push a store name or subtitle over the store's 30-character limit. The Jest store
  tests fail if it does.

## One command
From `promptly/`, on a clean tree:

    node scripts/rename.js --name "<Name>" --scheme <scheme>

This is a dry run that lists the files (136 today). Add `--write` to apply. It runs once: to choose
again, undo with `git checkout -- .` from the repository root and run it again.

It covers:
- the visible name in `src/` (7 dictionaries, samples, templates, diagnostics report), `app.json`
  (iOS permission texts and plugin options), `locales/`, store texts, TestFlight notes, the site
  pages, and the screenshot / feature-graphic / social-image scripts;
- `app.json` name and scheme (both ids stay);
- CI and E2E: `promptly://` links, Xcode workspace / scheme / `.app` / process name, the
  Maestro texts;
- the exported backup's file name (`<scheme>-scripts-<date>.json`);
- the tests that expect any of these.

Kept on purpose: the `slug` in `app.json` (it names the EAS project, which counts the build numbers: a new
slug would start again at build 1, and App Store Connect refuses a build number it already has),
`promptly-media` / `PromptlyMedia`, `promptly.db`, the backup format id
`promptly.scripts-backup` (older backups still import), RevenueCat product ids
(`promptly_pro_monthly`, `promptly_pro_annual`, `promptly_lifetime`), CI artifact and workflow file
names, folder names, the site URL path `/apps/promptly/`, docs and `store/README.md`.

Rehearsed on 2026-12-25 with "ReadyTake": typecheck, store claims (production, testflight, play,
with the site), all Jest tests and `expo prebuild` for both platforms passed, and the iOS project,
scheme and Android `app_name` carried the new name. No native build or E2E run was part of it.

Rehearsed again on 2026-12-27, after the permanent id was set, with "ReadyTake" and no `--id`: 136
files, both ids unchanged, all Jest tests passed. Typecheck, prebuild, native build and E2E were not
part of this second rehearsal.

## After `--write`
1. `npx tsc --noEmit`, `npx jest`, `node scripts/storeClaims.js --profile <profile> --site`.
2. Regenerate the images that have the name drawn in them (the script changes only their source):
   `store/play/feature-graphic.png` (`scripts/feature-graphic.py`), `../apps/promptly/og-image.png`
   (`scripts/og-image.py`) and the store screenshots. Look at `../apps/promptly/icon.png` and the app
   icon too.
3. Commit, then a full CI run (E2E uses the new Xcode name).
4. Set the final name in App Store Connect (App Information), RevenueCat and Play Console. The ids there
   must be the ones in `app.json`.

## Not covered by the script
- The store consoles and RevenueCat.
- The domain or URL path of the site, and the support e-mail address.
