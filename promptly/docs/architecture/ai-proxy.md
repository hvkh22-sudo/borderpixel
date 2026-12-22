# AI proxy (server/)

Cloudflare Worker, `POST /v1/studio`, `GET /v1/balance`, `POST /v1/integrity/challenge`, `POST /v1/integrity/attest`. Header `x-app-user-id` = RevenueCat app user ID.

Pipeline: validate (body ≤ 64 KB read with a byte cap — chunked bodies too; field limits, enums, language tag) →
daily budget check (the whole day's budget can't fit this request's worst case: 503 `busy_today` before any daily
unit or entitlement lookup is spent) → per-IP entitlement-lookup limit (5 × `IP_PER_DAY`, charged only when the entitlement is not cached; IPv6 keyed on its /64) →
entitlement (RevenueCat REST, cached 10 min) → free tier only: free-share check (the free share of the budget can't fit
this request's worst case: 503 `busy_today` before the per-IP unit is spent), then the per-IP daily limit
(`IP_PER_DAY`, default 40; paid ids can't be minted and are bounded by their quota, so a shared address such as CGNAT
or office Wi-Fi never locks out payers) → device integrity (see below) →
atomic quota consume (Durable Object) → **budget reservation**: the request's worst-case cost (input bounded by
characters, output by `max_tokens`) is atomically reserved against the daily cap before the call, and for free-tier
requests also against the free share (`FREE_BUDGET_SHARE`, default 50 %), so concurrent requests can't overshoot and
free traffic can't lock out payers → Claude call via `@anthropic-ai/sdk` `messages.parse` with a Zod schema
(`{script, alternatives}`), `effort: low`, `max_tokens` 4000 (hook: 800), 40 s timeout, **no SDK retry** → the
reservation is settled to the billed usage. Unknown bill (timeout, connection loss): the worst case stays counted;
rejected before generation (429/overloaded): released. Provider failures refund the user's quota; a refused or unusable
answer, or a request the client abandoned, keeps its charge. A refusal after the per-IP daily limit that sends nothing
(403 `integrity_required`, 429 unverified-paid `daily_limit`, 402 `quota_exceeded`) gives back the free per-IP daily
unit and any unverified-paid daily unit it spent, so blocked header-less traffic on a shared address cannot use up
the address's free allowance. `/v1/balance` and `/v1/integrity/*` are also IP-limited.

Quotas (env, provisional): free 5/month, subscription 150/month, lifetime 300 total, +100 per credit pack.
Errors: 400 invalid, 401 bad id, 402 quota, 403 integrity required (enforce, free tier), 413 too large, 429 `daily_limit` (`/v1/studio` per-IP entitlement-lookup cap, free-tier per-IP daily cap or unverified-paid daily cap; resets at the next UTC day) or `rate_limited` (provider rate limit, and the `/v1/balance` / `/v1/integrity/*` IP limits; short-lived), 422 refused, 502 upstream,
503 `busy_today` (daily AI budget, or the free share of it, is spent; lasts until the next UTC day; refused up front,
nothing is spent; refused at the reservation, the quota unit, any unverified-paid daily unit and any free per-IP daily
unit are refunded and the per-IP lookup unit stays spent, since it paid for the entitlement lookup) /
`temporarily_unavailable` (AI disabled, or the counter store failed; retry later) / `entitlement_unavailable`.

Prompt-injection hardening: creator text wrapped in `<creator_input>` tags (a tag inside the text is neutralized so it
can't close the data block) and declared as data in the system prompt; output is plain text shown as an editable draft (no tools, no actions).

Privacy: logs contain tool, plan, token counts, latency — never content. Anthropic API data handling per
Anthropic's commercial terms (to be disclosed in the privacy policy).

## Device integrity

Binds AI requests to genuine installs: Apple App Attest (iOS) and Google Play Integrity standard
requests (Android). Code: `server/src/integrity.ts` (protocol + policy), `appAttest.ts`, `x509.ts`,
`cbor.ts`, `playIntegrity.ts`; client `src/services/integrity.ts` (wraps `@expo/app-integrity` 58.0.2).

### Endpoints (all require `x-app-user-id`)
- `POST /v1/integrity/challenge` → `{challenge, expiresAt}`. 32 random bytes (base64url), stored in the
  user's Durable Object with a 5-minute TTL, **single use** (atomic take on verification), bound to the
  user id that requested it. Max 60 per user per day (`chal_issued:`). 404 when `INTEGRITY_MODE=off`.
- `POST /v1/integrity/attest` (iOS, once per install) body `{keyId, attestation, challenge}` → 200 / 400.
- Per-IP limit on both (`i:`, 5 × `IP_PER_DAY`, 429 `rate_limited`; IPv6 keyed on its /64). For a challenge
  it is spent only after the per-user daily cap allowed it (a request that cap refuses spends no `i:` unit;
  a challenge the `i:` cap refuses gives the per-user unit back). Applied to free and unknown ids only:
  an id whose cached entitlement is paying (subscription or lifetime) skips it, since paid ids cannot be
  minted and are bounded by their per-user cap, so ids spending a shared address's budget (CGNAT, office
  Wi-Fi) cannot cut a known subscriber off from signed requests. Only the entitlement cache is read on
  these routes (no RevenueCat lookup): an id not cached counts as unknown and is capped.

### iOS — App Attest
1. App: `generateKeyAsync()` once; key id kept in expo-secure-store. `attestKeyAsync(keyId, challenge)`
   (the module passes `clientDataHash = SHA256(challenge)`), then `/v1/integrity/attest`.
2. Server verifies per Apple's "Validating apps that connect to your server": CBOR `fmt = apple-appattest`;
   `x5c` chain → pinned **Apple App Attestation Root CA** (ECDSA P-384, valid to 2045); nonce
   `SHA256(authData || clientDataHash)` equals the octet string in credCert extension
   `1.2.840.113635.100.8.2`; `SHA256(credCert public key, X9.62 uncompressed) == keyId`;
   `rpIdHash == SHA256("<APPLE_TEAM_ID>.<IOS_BUNDLE_ID>")`; counter 0; aaguid `appattest\0…` (production)
   or `appattestdevelop` (accepted only if `APP_ATTEST_ALLOW_DEVELOPMENT=true`); credentialId == keyId.
   Stores `{publicKeySpki, environment, expiresAt}` under the user (400-day TTL, sliding: a verified
   assertion within 30 days of expiry writes the key's records again with a fresh 400 days, so an
   active key is renewed about once a year and one unused for 400 days expires) and binds keyId → user
   id (a key can never be registered to a second user).
3. Per request: headers `x-integrity-platform: ios`, `x-integrity-challenge`, `x-integrity-key-id`,
   `x-integrity-assertion` = `generateAssertionAsync(keyId, rawBody + challenge)`, i.e.
   `clientDataHash = SHA256(rawBody + challenge)`. Server: ES256 signature over
   `SHA256(authenticatorData || clientDataHash)` with the stored key, RP ID, and counter strictly greater
   than the stored one (atomic compare-and-advance in the Durable Object → replays rejected).
- Tested against Apple's own published example (Attestation Object Validation Guide) in
  `server/test/appAttest.test.ts`; assertions with ES256 keys generated in the test.
- Apple's extensions `apple_bundle_version_01` / `apple_validation_category_01` are parsed but not
  enforced (Apple does not publish the category value table). Fraud-metric receipts are not used yet.
- Note: Apple's example authData carries the extensions map with flags `0x40` (ED bit unset); the parser
  accepts that.

### Android — Play Integrity (standard request)
1. App: `prepareIntegrityTokenProviderAsync(EXPO_PUBLIC_PLAY_CLOUD_PROJECT_NUMBER)` once per process;
   per request `requestIntegrityCheckAsync(requestHash)` with `requestHash = hex(SHA256(rawBody + challenge))`.
   (Including the challenge in addition to the body adds single-use freshness on our side; Play also
   applies its own replay protection to standard tokens.)
2. Server: `POST https://playintegrity.googleapis.com/v1/{ANDROID_PACKAGE}:decodeIntegrityToken`
   `{integrity_token}` with an OAuth token from a service-account JWT (RS256 signed with WebCrypto,
   scope `https://www.googleapis.com/auth/playintegrity`, cached ~1 h). Secret: `PLAY_INTEGRITY_SA_JSON`.
3. Verdict accepted only if: `requestDetails.requestPackageName == ANDROID_PACKAGE`, `requestHash` matches,
   `timestampMillis` within the challenge TTL; `appIntegrity.appRecognitionVerdict == PLAY_RECOGNIZED`,
   `packageName == ANDROID_PACKAGE`, `certificateSha256Digest` ∩ `ANDROID_CERT_SHA256` ≠ ∅;
   `deviceIntegrity.deviceRecognitionVerdict` contains `MEETS_DEVICE_INTEGRITY`. Licensing verdict is
   not required.

### Enforcement (`INTEGRITY_MODE`, default `report`)
Runs after entitlement lookup and **before quota is consumed**; outcome is logged as
`{event: integrity, mode, status: verified|missing|failed, platform, reason, plan, decision}` (no ids, no content).

| Mode | Free tier, not verified | Paying (subscription, lifetime or credit packs), not verified |
|------|-------------------------|-------------------------------------------------------------|
| `off` | allowed, nothing checked | allowed |
| `report` | allowed, outcome logged | allowed, outcome logged |
| `enforce` | **403 `integrity_required`** | allowed, logged, capped at `UNVERIFIED_PAID_PER_DAY` (default 30) → 429 `daily_limit` |

Policy: **paying users are never hard-blocked by integrity failures** (Apple/Google outages, rooted but
paying devices, sideloads after purchase) — they are logged and rate-limited instead. Free tier is only
blocked under `enforce`. Verification errors (e.g. Google API down) count as "not verified" (fail closed
for free tier under `enforce`). The client never blocks: if the native module is missing (Jest, Expo Go,
unsupported device) or anything fails/times out (10 s), it sends no integrity headers; on a 403
`integrity_required` it discards its App Attest key and re-attests next time.

### Configuration
`wrangler.toml` vars: `INTEGRITY_MODE="report"`, `APPLE_TEAM_ID`, `IOS_BUNDLE_ID`,
`APP_ATTEST_ALLOW_DEVELOPMENT="false"`, `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256` (Play **app-signing**
certificate SHA-256, base64url, comma-separated), `UNVERIFIED_PAID_PER_DAY`. Secret:
`PLAY_INTEGRITY_SA_JSON`. App: `EXPO_PUBLIC_PLAY_CLOUD_PROJECT_NUMBER`.
Native setup (no config plugin exists in `@expo/app-integrity` 58.0.2, so nothing in `app.json`):
- iOS: enable the **App Attest** capability for the App ID; the entitlement
  `com.apple.developer.devicecheck.appattest-environment` (`development` / `production`) must end up
  in the signed app. EAS managed signing syncs capabilities from entitlements; if it is not present after
  prebuild, add it via `ios.entitlements` in `app.json`. Not yet verified on a build.
  - B112 check (2026-12-14): `npx expo config --type introspect` on commit 59f56a2 (local, no prebuild)
    gives an empty iOS entitlements mod result, so prebuild does **not** add the entitlement today. CI now
    reports it on every iOS build: step "App Attest entitlement after prebuild (report only)" in
    `promptly-ci.yml` ios-build (`.github/scripts/appattest-entitlement.py`) prints PRESENT or MISSING as
    a notice and in the job summary, and never fails the job. CI result (2026-12-18 check): MISSING, as expected
    (promptly-ci run 49773486685 on 60c82d3, ios-build job 153337947373: "MISSING in
    ios/Promptly/Promptly.entitlements (keys: none)"). Before AI is turned on: the founder enables the App Attest capability on the
    App ID (F2), then add `"ios": { "entitlements": { "com.apple.developer.devicecheck.appattest-environment": "production" } }`
    to `app.json` and check that the CI step says PRESENT. Not added now: it changes the signed app's
    capabilities and would need the App ID capability first.
- Android: link a Google Cloud project in Play Console → App integrity, enable the Play Integrity API,
  create a service account with access, put its JSON in `PLAY_INTEGRITY_SA_JSON`.

### Not verified yet
Real-device attestation/assertion from this app on iOS, real Play tokens and the Google decode response
shape (`tokenPayloadExternal`) against the live API (developers.google.com was unreachable from the build
environment; field names come from developer.android.com), entitlement presence in an EAS build.

## Data retention (2026-11-01)
Per-day counters (`d:`/`b:`/`i:` per IP, `chal_issued:`/`unverified:` per user, `spend:` global) are
deleted when the same counter is first written on a later day, and (since 2026-12-10) by a Durable
Object alarm a few minutes after the next UTC midnight, so the last counter of an IP address that
never returns is gone within about 24 hours too (`pruneDayCounters` in `server/src/quota.ts`). Expired
cache entries (unredeemed integrity challenges) are removed on the next cache write. Monthly and lifetime counters are kept.
App Attest key records (`aakey:`) and ownership records (`aakey_owner:`) expire at most 400 days after
the key was last used (renewed with a verified assertion in the last 30 days before expiry); the
per-user ownership index entry (`aakey_idx:`, since 2026-12-13) expires 30 days after its key, so the
same pruner removes it once the shared record it points to has had time to be pruned.
Challenges per user per day: 60 (was 300). The budget reservation assumes up to 3 input tokens per
character plus 2,000 tokens for the schema.

### Deletion requests (2026-12-13, `server/src/admin.ts`)
The privacy policy promises: email support with the anonymous purchase ID from Settings › Privacy &
data, and the server's data for it is deleted within 30 days. Operator steps:
`docs/launch/data-deletion-runbook.md`.

`POST /admin/delete-user`, header `Authorization: Bearer <ADMIN_TOKEN>`, body `{"userId": "<id>"}`.
- **Off unless configured:** with the `ADMIN_TOKEN` secret unset or shorter than 32 characters the
  route does not exist; the request continues to the public API like any unknown path (404 with an
  app user id header, the usual 401 without one, 503 while the AI gate is closed).
- Wrong or missing token: 401 `{"error":"unauthorized"}`, compared in constant time (SHA-256 of both
  sides, then a byte-wise XOR compare). The user id must pass the same validator as `x-app-user-id`
  (`isValidAppUserId` in `validate.ts`), otherwise 400 `invalid_user_id`.
- Runs **before** the AI kill switch and the public routes: works while `AI_ENABLED` is off, consumes
  no IP, quota or budget counter, needs no integrity token. It sends no CORS headers, so a browser
  page cannot call it (the `Authorization` header forces a preflight, which gets no grant).
- Answers 200 `{"erased": true}` whether or not anything was stored (repeatable; does not reveal
  whether the ID was known). Logs `admin_user_erased` with a count of shared records, never the ID.

**What it erases**
- The user's whole Durable Object (`user:<id>`, `ctx.storage.deleteAll()` plus `deleteAlarm()`):
  monthly / lifetime / credit-pack counters, the cached RevenueCat entitlement, App Attest key records
  (`aakey:`) and assertion counters (`aactr:`), unredeemed challenges, `chal_issued:` / `unverified:`
  day counters, the pruning bookkeeping, and the ownership index below. The erase is one atomic
  Durable Object call that also reports which cache entries it deleted.
- App Attest key ownership records in the shared `integrity` scope (`aakey_owner:<keyId>` → user id),
  expired ones included (they stay stored until the rolling pruner reaches them). They are keyed by
  key id, so since 2026-12-13 each registration first records the key id in an index entry inside the
  user's own scope (`aakey_idx:<keyId>`, a cache entry that expires 30 days after the key); keys
  registered earlier are found through the user's `aakey:` records. Key ids come from what the atomic
  erase reported, and the shared records are deleted **after** it. A record that now names another
  user is never deleted.
- **Racing a key registration:** the user's app may attest a key while the request runs. Because the
  key ids come from the atomic erase, a registration whose index entry was written before the erase
  is found; one whose index entry was erased under it checks for that entry after writing, and undoes
  its shared record and key record (answers 400 `attestation_failed`; the app sets up a key again on
  its next `integrity_required`). Covered by tests that inject the registration at each step.
- **Failures:** if deleting the shared records fails (after one in-request retry), the index entries
  are written back into the user's scope before answering 503 `erase_failed`, so repeating the request
  still finds them. Not covered: a failure in which the erase commits but its answer is lost on the way
  back to the Worker (the key ids are then unknown); the shared records expire after 400 days.
- **Requests in flight:** a studio or balance request already running for the user can write a counter
  (a refund, an entitlement cache entry) into the freshly erased scope. Ask the user to stop using AI
  features before the request if that matters; the runbook says what to tell them.

**What remains, and why**
- Per-IP day counters (`d:` / `b:` / `i:` in `ip:` / `ip6:` scopes): contain no user ID, cannot be
  linked to it, and are deleted within about 24 hours anyway (alarm after UTC midnight).
- Global spend totals (`spend:` / `spend_free:` in `global`): aggregate micro-dollar sums with no ID,
  pruned daily.
- Cloudflare's own request logs / observability (if enabled in the dashboard): the ID travels in the
  `x-app-user-id` header of normal API calls and in the deletion request body; the Worker never logs it,
  but Cloudflare's platform logs are governed by the account's log settings and retention.
- RevenueCat's customer record for the ID (purchases, entitlement history): held by RevenueCat, not by
  the Worker. Delete the customer in RevenueCat as part of the same request (see the runbook).
- Anthropic: the ID is never sent there. Script text sent for AI requests is kept by Anthropic under
  its own retention terms and is not linked to the ID by the Worker.
- If the same app install calls the API again after deletion, new counters start from zero under the
  same ID (the ID lives on the device).

Not unit-testable in Node: the Durable Object methods (`eraseScope`, prefix listing, and the
input-gate atomicity the race handling relies on). Checked on
2026-12-13 against a local `wrangler dev` (workerd, local state only): a user's 60 daily challenges
were used up, the deletion route answered 200, the same user could then get a challenge again while a
second user's exhausted counter stayed at its limit; a second deletion answered 200; no log line held
the ID. Not run against a deployed Worker.

## Before production (required)
- Device integrity: configure Team ID / package / cert digests / service account, verify on real
  devices, then switch `INTEGRITY_MODE` to `enforce` before free-tier AI goes live.
- **Spoofed user IDs (security review 2026-11-01, confirmed by probe):** `x-app-user-id` is the only
  identity. Anyone who learns a paying user's anonymous RevenueCat ID can read their balance and spend
  their AI requests (all of them under `report`, 30/day under `enforce` via the unverified-paid cap).
  **Built 2026-11-21, off by default:** `PAID_REQUIRES_INTEGRITY=true` (with `INTEGRITY_MODE=enforce`)
  removes the unverified paid allowance: paid quota and `/v1/balance` need a verified App Attest / Play
  Integrity proof for that ID (the app signs the balance request only when the server answers
  `integrity_required`). Trade-off: a paying user on a device that cannot pass verification (rooted,
  some emulators) loses AI. Founder decision before AI goes live; recommended on.
- **Free-tier draining:** random IDs each get the free allowance; with rotating IPs the free daily budget
  can be spent by one attacker until `enforce` is on. `enforce` is a deploy gate, not optional.
  **In code since 2026-12-09** (`server/src/gate.ts`): with `AI_ENABLED=true` the Worker answers
  503 `integrity_not_enforced` unless `INTEGRITY_MODE` is `enforce`. `AI_ALLOW_UNENFORCED=true` lifts
  the gate on purpose, for on-device verification in `report` mode; remove it before launch.
  `INTEGRITY_MODE` ignores case and spaces, and an unknown value (a typo) counts as `enforce`.
- Founder approval of model, allowances, budget; set `AI_ENABLED=true`.
- Quality eval across models (see docs/business/ai-unit-economics.md).

## Security review 2026-11-30
- Fixed: sandbox (TestFlight / test-track) purchases no longer grant paid AI allowances
  (`ALLOW_SANDBOX_PURCHASES=true` only for the founder's own testing); a timeout or lost connection
  keeps the user's charge (bill unknown) instead of being a free retry against the budget; the
  creator-input tag filter also catches whitespace, zero-width and full-width look-alikes; the Studio
  `tool` route param is checked before it can reach analytics; release workflows run with
  `contents: read`.
- Fixed 2026-12-02: cache pruning is bounded (`pruneCacheBatch`: at most 128 keys per cache write,
  a cursor walks the whole cache across calls), so an attestation no longer lists every user's key.
- Open (founder, dashboard): restrict "Sandbox testing access" in RevenueCat.
