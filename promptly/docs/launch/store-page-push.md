# Fill the App Store page from the repository

The workflow `promptly-store-page` copies the approved English and Hebrew texts, and the screenshots if asked,
into App Store Connect for the first version (1.0.0). It never sends the app to App Review.

## What a push overwrites
- **In each language:** Name, Subtitle, Promotional Text, Description, Keywords, Support URL, Marketing URL and
  Privacy Policy URL. The optional User Privacy Choices URL is emptied (we have no such page).
- **On the version:** version number, Copyright, release option (always "Manually release this version");
  phased release is switched off.
- **Only with `screenshots_run`:** the screenshots for iPhone 6.9", iPhone 6.3"/6.1" and iPad 13". Pictures
  already there in these sizes are deleted.

Nothing else changes, with one exception: a preview video in a size our eas-cli does not know yet (iPhone
Duo, for example) is deleted.

## What stays by hand
App Review contact and notes, age rating, App Privacy, category, prices, in-app purchases, preview video,
screenshots taken on a real phone, other screenshot sizes, choosing the build, and sending the app to App
Review. `release-day-runbook.md` names the file to copy from for each field.

## How to run it
Edit `.github/store-page-request.json`, raise `request` by one, and push the file to the work branch.
1. **Check** (`"action": "check"`) uses no secret, contacts neither Apple nor Expo and changes nothing. The
   log lists every field with its length, or says what is wrong.
2. **Push** (`"action": "push"`, with `bundle_id` and `app_name`). `bundle_id` must be the app's own,
   `com.borderpixel.teleprompter` (the one in `app.json`): any other id stops the run. Before it: the app exists in App Store
   Connect, a `promptly-testflight` check is green (same secrets), and `app_name` is letter for letter the
   text of `store/metadata/en-US/name.txt`. After it: read the page once, and set the file back to `check`.
3. **Screenshots:** put the number of a successful `promptly-store-screenshots` run (it is in the address of
   the run; at most 30 days old) in `screenshots_run`. Those pictures are simulator drafts without the
   camera, so choose the final set first (`screenshots-and-preview-2026-12-08.md`).

If a push ends in red, part of the page may already be filled: read the red line, fix it and push again.
