# Rename checklist (for when the final name is chosen)

"Promptly" is a working name and the ids are `app.promptly.placeholder`. Set the final name and the
final ids together, before the first store upload: after it the bundle id / package of that store
listing can never change.

## Before running it
- The name: letters, digits, spaces, dots and hyphens, 1-29 characters, at least one
  Latin letter, no apostrophe. The Xcode project is the name without spaces and punctuation
  ("Ready Take" builds `ReadyTake.app`); the script prints it.
- Check trademark and store availability first.
- A long name can push a store name or subtitle over the store's 30-character limit. The Jest store
  tests fail if it does.

## One command
From `promptly/`, on a clean tree:

    node scripts/rename.js --name "<Name>" --scheme <scheme> --id <reverse.dns.id>

This is a dry run that lists the files (200 today). Add `--write` to apply. It runs once: to choose
again, undo with `git checkout -- .` from the repository root and run it again.

It covers:
- the visible name in `src/` (7 dictionaries, samples, templates, diagnostics report), `app.json`
  (iOS permission texts and plugin options), `locales/`, store texts, TestFlight notes, the site
  pages, and the screenshot / feature-graphic / social-image scripts;
- `app.json` name, slug, scheme and both ids;
- CI and E2E: app id, `promptly://` links, Xcode workspace / scheme / `.app` / process name, the
  Maestro texts; `server/wrangler.toml` ids;
- the exported backup's file name (`<scheme>-scripts-<date>.json`);
- the tests that expect any of these.

Kept on purpose: `promptly-media` / `PromptlyMedia`, `promptly.db`, the backup format id
`promptly.scripts-backup` (older backups still import), RevenueCat product ids
(`promptly_pro_monthly`, `promptly_pro_annual`, `promptly_lifetime`), CI artifact and workflow file
names, folder names, the site URL path `/apps/promptly/`, docs and `store/README.md`.

Rehearsed on 2026-12-25 with "ReadyTake": typecheck, store claims (production, testflight, play,
with the site), all Jest tests and `expo prebuild` for both platforms passed, and the iOS project,
scheme and Android `app_name` carried the new name. No native build or E2E run was part of it.

## After `--write`
1. `npx tsc --noEmit`, `npx jest`, `node scripts/storeClaims.js --profile <profile> --site`.
2. Regenerate the images that have the name drawn in them (the script changes only their source):
   `store/play/feature-graphic.png` (`scripts/feature-graphic.py`), `../apps/promptly/og-image.png`
   (`scripts/og-image.py`) and the store screenshots. Look at `../apps/promptly/icon.png` and the app
   icon too.
3. Commit, then a full CI run (E2E uses the new id and Xcode name).
4. Create the RevenueCat project, App Store Connect app and Play Console app with the final name and
   ids. Run `eas init` only now (the slug is part of the EAS project).

## Not covered by the script
- The store consoles and RevenueCat.
- The domain or URL path of the site, and the support e-mail address.
