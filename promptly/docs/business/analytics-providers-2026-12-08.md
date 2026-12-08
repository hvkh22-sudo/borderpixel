# Product analytics providers: comparison (proposal)

> **Status:** research for a founder decision. **No provider is chosen, nothing is enabled, no
> account exists, no key is in the app.** Prepared 2026-12-08. Prices and plans change often:
> **the founder must re-check every figure on the vendor's live page before deciding.**

## 0. What we would send (from the code)

- Events: the `AnalyticsEvent` union in `src/services/analytics.ts` (19 events). Payloads are enums,
  booleans, counts and durations only (e.g. `recording_completed {mode, durationSec}`,
  `captions_generated {words, durationSec}`, `purchase_completed {product}`, error codes such as
  `recording_failed {code}`). Never script text, transcripts, audio, video or personal data.
- Opt-in: `track()` does nothing until `setAnalyticsEnabled(true)`; the default is off.
- Transport: `src/services/analyticsTransport.ts` batches events (20 per batch, 30 s flush,
  in-memory queue of 200) and adds only a **random per-launch session id** plus app version and
  platform. No device id, advertising id or user id. `httpJsonAdapter` POSTs
  `{session, app, events}` with only a `Content-Type` header. `resolveAdapter` returns null for any
  named provider today.
- Consequence: no vendor accepts our batch shape as-is (each documents its own body, see §2), so
  enabling any provider needs either a small provider-specific adapter or a relay on our Worker.
  Because the session id changes every launch, no provider can count returning users or
  retention; that is the privacy trade-off we already made.

## 1. How the evidence was gathered

Direct fetches of posthog.com, amplitude.com, mixpanel.com, telemetrydeck.com and aptabase.com
**failed** (hosts not reachable from this environment). Each claim is therefore tagged:

- **[F]** page fetched and read (GitHub raw files, developer.apple.com).
- **[E]** vendor page seen only as a search-result excerpt (the page itself was not loaded).
- **not verified**: not found, only third-party, or sources conflict.

All sources accessed 2026-12-08; IDs refer to §7.

## 2. Comparison

| | PostHog | Amplitude | Mixpanel | TelemetryDeck |
|---|---|---|---|---|
| Free tier | 1,000,000 events/month, shared by anonymous and identified events [S2 E][S5 F] | 2M events/month ("Free") [S9 E] | 1M monthly events; at the limit platform access is limited, no overage charge [S14 E][S15 E] | 50,000 events/month for accounts created on/after 2026-07-01 (100,000 for older accounts) [S20 E] |
| First paid price | Pay-as-you-go: 1,000,001–2,000,000 events at $0.00005/event (anonymous rate) [S1 E]; identified-event surcharge rate **not verified** (sources conflict) | Plus "starts at $0", first 2M free, credit card required, scales with volume up to 70M [S9 E]; actual per-event or monthly price **not verified** | Growth: first 1M free, then per event [S14 E]; per-event rate **not verified** (only a community AI answer gives $0.00028); listed example 20M events/month = $2,289/month on monthly billing [S14 E] | New "starter plan" announced [S20 E]; its price and limit **not verified** (€19 / 1.5M on G2 is undated and predates the July 2026 change) |
| EU data residency | Yes: PostHog Cloud EU, AWS eu-central-1 Frankfurt, separate instance [S6 E] | EU data centre in Frankfurt exists [S12 E]; available on the free plan **not verified** (official page offers a free EU sign-up, older forum staff replies say paid only) | Yes, chosen at project creation, cannot be switched later; "all plans, at no charge" [S17 E] | EU-only hosting claimed: Azure Amsterdam, AWS Frankfurt, Hetzner Falkenstein/Nürnberg; German company [S23 E] |
| Plain HTTP capture (no native SDK) | Yes: `POST https://eu.i.posthog.com/batch/` (or `/i/v0/e/`), project token as `api_key` in the JSON body [S3 F] | Yes: `POST https://api.eu.amplitude.com/2/httpapi`; < 1 MB and < 2,000 events per request [S11 E] | Yes: `api-eu.mixpanel.com` ingestion host [S17 E]; exact `/track` body and auth **not verified** | Yes: `POST https://nom.telemetrydeck.com/v2/` (namespaced URL variant exists) [S21 E] |
| Works from React Native via HTTP | Yes in principle (plain `fetch`; no native code needed). Not tested. | Yes in principle. Not tested. | Yes in principle. Not tested. | Yes in principle. Their JS SDK is **not** officially React Native compatible (needs `crypto`) [S22 F]; a community React package claims RN/Expo support [S24 E] |
| Identifier needed | `distinct_id` required per event; events without it are dropped with `200 OK` [S3 F]. A random UUID with `$process_person_profile: false` makes events anonymous (cheaper) [S3 F][S5 F] | `user_id` or `device_id` required, min 5 chars [S11 E] | Each event carries a `distinct_id` (SDKs make a random one) [S19 E]; HTTP rule **not verified** | `clientUser` string, salted and SHA-256 hashed again server-side [S21 E] |
| IDFA / ATT | None needed over HTTP (we send no IDFA). RN SDK's IDFA behaviour **not verified** [S8 F] | Over HTTP: none. Their RN SDK tracks Android ADID by default (`trackingOptions.adid`) and does not support IDFA/IDFV [S13 E]: a reason **not** to use the SDK | Over HTTP: none. RN SDK "does not use IDFA", no ATT needed [S18 E] | None. Hashing of `clientUser` by design [S21 E] |
| Self-host | Yes: MIT "hobby" Docker Compose, no support; PostHog says ~100k events/month before moving to cloud [S7 E] (another PostHog page says ~300k: conflict) | **not verified** (only third-party claims of cloud-only) | **not verified** (only a competitor's claim that none exists) | **not verified** (none found) |
| Free-tier retention | 1 year, not customisable [S4 F] | 1 year (Plus 2 years) [S10 E] | Events deleted after 2 years (projects created since 2025-09-01; Free plan is 2 years) [S16 E] | **not verified** |
| Notable risks | US company even with EU hosting; rich product invites identification later; IP-based geo enrichment by default **not verified**, check and disable | Free-plan EU **not verified**; paid price opaque; SDK default ADID | Residency is fixed at project creation; paid rate opaque; IP geolocation behaviour **not verified** | Smallest free tier (50k); paid price unknown after July 2026 change; Apple/Swift-first, RN is second-class |

### Aptabase (5th, open-source privacy option)

- Free: 20,000 events/month; paid from $10/month for 200,000 events up to $450 for 50M; no
  overage fees, collection pauses at the limit [S25 E]. EU or US residency on every plan [S25 E].
- Official React Native SDK `@aptabase/react-native`; the region comes from the app key and maps to
  `https://eu.aptabase.com` or `https://us.aptabase.com`; a self-hosted host is supported [S27 F].
  Each event carries `sessionId` (rotated after inactivity), `eventName`, `props` and system props
  (locale, OS name/version, app version/build, SDK version); no device id is set in that code [S27 F].
- Server AGPLv3, SDKs MIT; "minimal usage data without using unique identifiers"; self-hosting is
  free via Docker Compose (ClickHouse) [S26 F][S28 F].
- Retention: **not verified**. Plain-HTTP use without the SDK: endpoint and auth header **not
  verified** (our adapter sends no auth header today, so it would need a change).

### Volume, for scale (illustrative arithmetic, not a forecast)

1,000 opted-in users x 30 events/month = 30,000 events/month. That is inside every free tier
above except Aptabase's 20k. PostHog's and Amplitude's free tiers leave the most headroom.

## 3. App Store privacy label (iOS) if a provider were enabled

Apple definitions [S29 F]: *Product Interaction* = "app launches, taps, clicks, scrolling
information, … or other information about how the user interacts with the app"; *Device ID* =
"the device's advertising identifier, or other device-level ID"; *Tracking* = linking app data
"with Third-Party Data for targeted advertising or advertising measurement", or sharing it with a
data broker. Data stays "not linked" only if direct identifiers are stripped before collection and
there is no later re-linking; personal data under privacy law is "linked".

Changes to `docs/launch/app-privacy-ios.md` (§2 table, §3.3 manifest), same for all four providers
when used over HTTP with our transport:

| Row | Proposed answer | Why |
|---|---|---|
| Usage Data → Product Interaction | **Add**: collected, **Not linked** (proposed), Tracking **No**, purpose Analytics | Events are interactions; only a per-launch random id; must **not** carry the RevenueCat ID |
| Diagnostics → Other Diagnostic Data | **Decision**: add (conservative) if error-code events (`recording_failed`, `voice_follow_failed`, `captions_failed`) are sent | Error codes may count as diagnostics |
| Purchases → Purchase History | Already declared with Analytics purpose; no new row | `purchase_*` events are enums only |
| Identifiers → Device ID / User ID | **No new row** | We send no IDFA/IDFV/install id. Would change if a vendor SDK were used instead of HTTP |
| Tracking / ATT | Still **No**; no ATT prompt; `NSPrivacyTracking` stays false, no tracking domains | No third-party ad data, no data broker |
| Manifest | Add `NSPrivacyCollectedDataTypeProductInteraction` (Linked false, Tracking false, Purpose Analytics) | Keep label and manifest consistent |

"Product Improvement Programs" exemption [S29 F]: optional to disclose only if opt-in with two
clear choices in the UI, not linked, no effect on features, changeable any time, used only to
improve the app. Our toggle may qualify, but the presentation must match exactly.
**Proposal: declare anyway** (simpler, safer); founder/legal decision.

Open point (all vendors): the provider sees the device IP at ingestion. Whether each vendor derives
location from it by default is **not verified**. If it does, disable it, relay via our Worker, or
declare Coarse Location.

## 4. Google Play Data safety if a provider were enabled

Changes to `docs/launch/data-safety-android.md` §3:

- **App activity → App interactions**: collected, **Optional** (opt-in), purpose Analytics, not
  ephemeral. Shared: **No** if the vendor's DPA makes it a service provider (**ASSUMPTION**,
  confirm the DPA).
- **App info and performance → Diagnostics**: same decision as iOS for error-code events.
- **Device or other IDs**: no change (already declared for RevenueCat); analytics adds none.
- §3's closing note says the toggle defaults to on; that is out of date (it is opt-in since
  2026-10-30, per `app-privacy-ios.md` §4). Fix that line when the form is re-answered.

## 5. Integration notes (no code changed)

- Write keys: PostHog and Amplitude put the project key in the JSON body [S3 F][S11 E]; our
  adapter would have to embed it in the bundle. Treat it as public, write-only (vendor-specific
  guarantee **not verified**). Alternative: relay through the existing Cloudflare Worker, which
  hides the key and the user IP from the vendor, but adds Worker load and is a processor change.
- Map our `session` to: PostHog `distinct_id` + `$process_person_profile: false`; Amplitude
  `device_id` (UUID meets the 5-char minimum); TelemetryDeck `clientUser`; Aptabase `sessionId`.
- Use a separate dev/test project (TelemetryDeck has `isTestMode` [S21 E]) so `__DEV__` builds do
  not pollute data.

## 6. Recommendation (proposal only, needs founder approval)

**Nothing is enabled and nothing should be until the founder approves a provider, the label
changes in §3–4, and the DPA.**

For "opt-in, no identifiers, small volume, EU users", the proposal is **PostHog Cloud EU over the
plain HTTP `/batch/` API with anonymous events** (`$process_person_profile: false`, per-launch
UUID). Reasons: the largest free tier (1M/month) for zero spend; a documented HTTP batch endpoint
that fits our adapter without a native SDK; Frankfurt hosting; 1-year free retention; an MIT
self-host exit if needed. Before enabling: confirm on the live page the free tier, the
anonymous-event price, and how IP/GeoIP is handled.

**Runner-up: Aptabase (EU region)** if the founder prefers a vendor whose model has no
identifiers at all and an open-source server, and accepts a 20k free tier (then $10/month).
TelemetryDeck is a good privacy fit but has a smaller free tier, an unconfirmed paid price and
second-class React Native support. Amplitude and Mixpanel work over HTTP but are built around
identified users, and their pricing and free-plan EU details are the least clear.

## 7. Sources (all accessed 2026-12-08)

| ID | URL | How |
|---|---|---|
| S1 | https://posthog.com/pricing | E |
| S2 | https://posthog.com/docs/product-analytics/pricing.md | E |
| S3 | https://raw.githubusercontent.com/PostHog/posthog.com/master/contents/docs/api/capture.mdx | F |
| S4 | https://raw.githubusercontent.com/PostHog/posthog.com/master/contents/docs/data/events-retention.mdx | F |
| S5 | https://raw.githubusercontent.com/PostHog/posthog.com/master/contents/docs/data/anonymous-vs-identified-events.mdx | F |
| S6 | https://posthog.com/blog/posthog-cloud-eu ; https://posthog.com/faq | E |
| S7 | https://posthog.com/docs/self-host ; https://posthog.com/blog/best-open-source-analytics-tools.md | E |
| S8 | https://raw.githubusercontent.com/PostHog/posthog-js/main/packages/react-native/README.md | F |
| S9 | https://amplitude.com/pricing ; https://amplitude.com/plus | E |
| S10 | https://amplitude.com/docs/admin/billing-use/plans-and-billing | E |
| S11 | https://amplitude.com/docs/apis/analytics/http-v2 | E |
| S12 | https://amplitude.com/get-started-eu ; https://community.amplitude.com/data-instrumentation-57/data-residency-525 | E |
| S13 | https://amplitude.com/docs/sdks/analytics/react-native/react-native-sdk/instrument-and-configure | E |
| S14 | https://mixpanel.com/pricing/ | E |
| S15 | https://docs.mixpanel.com/docs/pricing | E |
| S16 | https://docs.mixpanel.com/docs/privacy/gdpr-compliance | E |
| S17 | https://docs.mixpanel.com/docs/privacy/eu-residency ; https://mixpanel.com/de/security-privacy | E |
| S18 | https://www.npmjs.com/package/mixpanel-react-native | E |
| S19 | https://docs.mixpanel.com/docs/tracking-methods/id-management | E |
| S20 | https://telemetrydeck.com/blog/pricing-update-2026/ | E |
| S21 | https://telemetrydeck.com/docs/ingest/v2 | E |
| S22 | https://raw.githubusercontent.com/TelemetryDeck/JavaScriptSDK/main/README.md | F |
| S23 | https://telemetrydeck.com/docs/guides/privacy-faq/ | E |
| S24 | https://telemetrydeck.com/docs/guides/react-setup | E |
| S25 | https://aptabase.com/pricing | E |
| S26 | https://raw.githubusercontent.com/aptabase/aptabase/main/README.md | F |
| S27 | https://raw.githubusercontent.com/aptabase/aptabase-react-native/main/src/client.ts (+ `src/constants.ts`) | F |
| S28 | https://raw.githubusercontent.com/aptabase/self-hosting/main/README.md | F |
| S29 | https://developer.apple.com/app-store/app-privacy-details/ | F |
