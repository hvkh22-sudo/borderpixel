# Review status: Spanish (Latin America), Google Play (es-419)

**Machine translation, native review pending (F15).** Translated from `en-US` on 2026-12-13 with the
terms of the app's own glossary (`src/localization/es.ts`, header). Not reviewed by a
native speaker. Nothing in this folder is to be pasted into the store console before that review.

Check in the review:
- Tone and addressing as in the app (never gendering the reader).
- Claims: "captions are made on your phone" and Voice Follow depend on the device's speech recognition
  for this language; neither has been tested on a phone in this language.
- Field limits and claims are checked by `scripts/__tests__/storeMetadata.test.js` and
  `node scripts/storeClaims.js --site`; rerun both after any edit.

When the review is done, replace this file's first line with the reviewer and date (B122).
