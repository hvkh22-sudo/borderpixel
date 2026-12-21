# Test plan

## 0. Automated (run on every change)
`npm run typecheck && npm test` · `npx expo export --platform ios|android` · `cd server && npm test`.

## 1. Technical PoC on devices (release gate — not yet executed)
| ID | Test | Pass criteria |
|---|---|---|
| REC-01 | 60 s 1080p front-camera take | File plays in Photos/Gallery, correct orientation, ~30 fps |
| REC-02 | Overlay absence | Export frame-by-frame review: no prompter text/backdrop in any frame (both platforms) |
| REC-03 | A/V sync | Clap test: audio/video offset ≤ 45 ms (iOS); Android muxed path ≤ 80 ms (adjust after baseline) |
| REC-04 | Interruptions | Incoming call / Siri / app background during take → file finalized, take saved |
| REC-05 | Low storage | < 300 MB free → recording blocked with message; mid-take maxFileSize stop saves file |
| REC-06 | 10-minute take | No crash, file intact, thermal state noted |
| REC-07 | Rotation / orientation metadata | Portrait + landscape takes display correctly |
| REC-08 | Front-camera mirroring | Document whether saved file is mirrored; confirm product choice |
| REC-09 | Mic route change | Plug/unplug wired + Bluetooth mic mid-take: no crash; audio continues |
| MIC-01 | Mic check (setup screen) | iOS + Android, each with built-in, wired, USB-C/Lightning and Bluetooth (AirPods / earbuds) mic: normal speech at arm’s length → “Sounds good”; whisper / phone at 2 m → “Too quiet”; shouting into the mic from 5 cm → “Clipping”; mic covered or muted → “No sound detected”. Input name shown matches the connected mic (note Android USB reports “Unknown device type” but a product name). Bluetooth input shows the earbud-quality note. Live meter moves with the voice. Record the dBFS samples per case and calibrate `DEFAULT_MIC_THRESHOLDS` (initial values; iOS meter = average power, Android = peak). After the check, “Open camera” → the take has full-quality audio from the expected input (camera owns the session; no silent take, no “mic in use” error), and on iOS Voice Follow still works. The temporary clip is gone from the cache directory |
| REC-10 | YouTube preset (landscape) | Rotation lock off, phone sideways: camera controls in trailing column, prompter readable; saved file is 16:9 landscape ~1920×1080 and plays upright in Photos/Gallery (iOS + Android). With rotation lock on, the “Turn your device sideways” hint shows and the file stays portrait |
| REC-11 | TikTok / Reels / Shorts preset | Saved file is 9:16 portrait ~1080×1920 at ~30 fps; tilting the phone mid-take does not flip the file orientation; reading line sits near the lens; new captions default to the lower safe position |
| REC-12 | Talking head 60 fps preset | Device with 60 fps format records ~60 fps (check metadata); device without it falls back to 30 fps with no error. Android: confirm CameraX picks a 16:9 size for the landscape target (sensor-coordinate handling of `targetResolution`) |
| VF-01 | VF + recording coexist (iOS) | Recording has full-quality audio AND prompter follows speech |
| VF-01b | iOS separate-audio fallback (Diagnostics → iOS Voice Follow audio → Separate) | Prompter follows; take has full audio after “Finalizing…”; clap-test sync within ±1 frame; note merge time per minute of video |
| VF-02 | VF + recording (Android 13/14/15/16) | Video-only + persisted WAV muxed; audio continuous across recognizer restarts |
| VF-03 | Latency | Word spoken → line moves: median measured and recorded (target to set from baseline) |
| VF-04 | Behaviors | Pause holds; repeat no back-jump; skip paragraph recovers; tap-to-resync works |
| VF-05 | Learned speaking rate | After 2+ Voice Follow takes ≥ 10 s, “Your pace” in setup is within ±10 % of words read ÷ time (stopwatch); tap-to-resync jumps do not inflate it; “Use my pace” sets Timed speed; app restart keeps it; Delete all data clears it |
| CAP-01 | Transcribe 60 s take | Captions produced on-device, ≤ 1× real time on recent devices |
| CAP-02 | No speech take | "We didn't hear any speech" shown; no fabricated text |
| CAP-03 | Burn-in (internal builds only: `development`, `preview` and the CI test APK) | Captioned MP4 matches preview style/position; original unchanged. Release builds have burn-in off: see PROD-01 |
| CAP-04 | SRT | Opens in a subtitle editor; timings match |
| CAP-05 | Android 10-min take | Shows “Part n of 13”; captions cover the whole take with no doubled or missing words at each ~49 s boundary; Cancel stops within one part; temp WAV parts deleted from cache |
| CAP-06 | iOS 5–10 min take | Either full captions, or the “captions stop at …” notice when recognition ends early — never invented text; no notice on a take that simply ends in < 3 s of silence |
| CAP-07 | Word highlight (free since 2026-12-13) | The caption preview lights the spoken word in the style’s highlight colour (Soft Box, Creator Bold, Pop) on both platforms; edited cues render without highlight; a free user gets it with **no paywall** (`entitlements.ts` `FREE_FEATURES`). Burned-in MP4 check only on an internal build (CAP-03); a release build exports no captions in the video (PROD-01) |
| TRIAL-01 | Free Voice Follow count (free user, fresh install) | Set up › Voice Follow shows “10 free Voice Follow takes left” (Hebrew: “טייקים חינמיים שנותרו עם מעקב קולי: 10”). Each take **started** in Voice Follow lowers it by one (a take stopped after 2 s still counts); Manual and Timed takes do not change it. App restart keeps the number. Not shown on a device without Voice Follow (PAY-03) or for a Pro user |
| TRIAL-02 | Count reaches 10 → paywall | After the 10th Voice Follow take: tapping Voice Follow in Set up opens the paywall with “You’ve used your free Voice Follow takes.”; closing it leaves the previous mode selected; Manual and Timed still record, captions and export still work (no other lock). A deep link `record/<id>?mode=voice` does not bypass it |
| TRIAL-03 | Count survives Delete all; Pro lifts it | Settings › Privacy & data › Delete all my data, then Set up: still 0 left and the paywall opens (the counter is kept by design). Sandbox purchase of any plan: Voice Follow works with no count shown. Restore purchases on a reinstall brings unlimited Voice Follow back |
| PAY-01 | Copy the anonymous purchase ID | Settings › Privacy & data › “Anonymous purchase ID”: tap → “Purchase ID copied.”; pasting into a mail draft gives the same ID as the RevenueCat customer (sandbox dashboard). Offline or before purchases load: the row is missing or shows the copy-failed message, never a crash. The ID never appears in the diagnostics report |
| PAY-02 | Paywall on a release build | No AI line (benefit list is “Unlimited Voice Follow” only, on a capable device); Lifetime note “All Pro features. One payment, no renewal.”; the renewal sentence matches the platform (Apple Account / Google Play); Terms and Privacy open the hosted pages (HTTP 200 after the merge to `main`) |
| PAY-03 | Device without Voice Follow (Android 12, or a speech language the phone cannot recognize) | Set up shows Voice Follow unavailable with the reason; no free-take count; the free counter does not move; the paywall shows no “Unlimited Voice Follow” and does not look broken with an empty benefit list (title, plans, legal text, Restore still shown) |
| PROD-01 | Release-profile build (TestFlight / Play internal track, not the CI APK) | Export shows no “Burn captions into video” switch, shows “Share captions (.srt)” and the note “Videos are exported without captions…”; the saved video has no captions; the SRT opens in a subtitle editor with matching timings (CAP-04); Settings › Diagnostics has no burn-in override; no AI entry point anywhere (Create, editor, paywall) |
| IPAD-01 | iPad: layout (supportsTablet: true) | Recent iPad, iPadOS 26, portrait and landscape: Home, editor, Set up, record, Takes, Settings, paywall render in the centered column with nothing cut off or stretched; the prompter is readable and sits near the front camera; Split View / Slide Over and rotation mid-screen do not crash; Help › Contact support opens a mail draft (or a clear message when no mail account is set up) |
| IPAD-02 | iPad: recording | 15 s front-camera take in portrait and in landscape: file plays upright in Photos, ~30 fps; no prompter text or backdrop in any frame (REC-02); A/V sync by clap test (REC-03); Voice Follow follows speech (VF-01) |
| IPAD-03 | iPad: captions, export, purchases | Captions generate on the device; Export saves the video and shares the SRT (PROD-01); paywall shows local prices, a sandbox purchase and Restore work; the free Voice Follow count behaves as TRIAL-01 |
| PUR-01..12 | Sandbox purchases | monthly, annual, lifetime, cancel, decline, pending (Ask to Buy), expiry, renewal, refund, restore, sub→lifetime, offline after purchase, reinstall |
| AI-01 | Studio happy path | Each tool returns a draft; version history keeps original |
| AI-02 | Quota / offline / provider error | Correct messages; quota not charged on failure |
| A11Y-01 | VoiceOver + TalkBack | Full core journey operable |
| RC-01 | Bluetooth page-turner + keyboard (docs/architecture/remote-control.md) | iOS + Android, with (a) a page-turner sending arrows, (b) one sending PageUp/PageDown, (c) a Bluetooth keyboard: on the record screen ↓/→/PageDown/Space move the script forward ~3 lines and ↑/←/PageUp back, in Manual, Timed and Voice Follow, before and during a take; in Timed, Space plays/pauses; Enter does nothing by default and with “Remote can start/stop recording” on starts and stops a take (no double toggle on one press); no software keyboard appears (iOS); while an alert is up (Close during a take) the keys do nothing behind it (Enter must not stop the take; Return/Escape answer the alert), and they work again once it closes and after background → foreground; with the setting off, keys do nothing. Android: after an arrow press, check whether a button gets focus and whether Space/Enter then activate it (known risk); media keys on a remote that has them. Note which remote models work. Volume-key remotes are expected not to work |
| AUD-01 | Other apps' audio during a take | Android: music or a podcast playing on the speaker pauses when the countdown starts (transient audio focus), is not heard in the take (Timed and Voice Follow), and may resume after the take; also check the mic check verdict with music playing. iOS: music stops when Record opens (camera session); note whether it resumes after leaving Record (nothing deactivates the session yet); with the 'separate' Voice Follow fallback (VF-01b), note whether music keeps playing into the take (recognizer uses mixWithOthers) |
| KB-01 | Keyboard over sheets and keyboard screens | Android 10 (API 29), Android 11-14 and Android 15+: New folder sheet, rename, AI Studio prompt, captions editor and script editor on a 360x640 phone: the field and its primary button stay above the keyboard, no double lift (API 30+ pads in JS since the window is edge-to-edge; API 29 relies on the OS resize). Library search: first tap on a result opens it; last result scrolls above the keyboard |
| CAP-08 | Captions without an on-device recognizer | Android 13+ phone whose Diagnostics shows 'On-device recognition: No': the take screen does not offer Captions (or shows the 'needs on-device speech recognition' reason), never an endless Retry |
| CAP-09 | Leaving the app during a caption render (internal builds with burn-in) | iPhone: start Save to Photos or Share with Burn in captions on; while 'Rendering NN%' shows, press Home, wait 10 s, come back. Expected: 'Rendering stopped when Promptly left the screen… Keep Promptly open…', not the generic 'Export failed'; original take unchanged; a second try with the app open completes. Android: same steps; the render may finish in the background (success is fine); if it fails, the same message shows |
| VF-06 | iOS separate audio: take ended by Home | Diagnostics → iOS Voice Follow audio → Separate. Start a Voice Follow take, press Home to end it, come back within a minute. Expected: the take opens with sound (merge retried once the app is active; Diagnostics shows mux_retry_after_background if the first merge was stopped); if away longer than 10 minutes, 'Saved without sound' with Restore sound working |
| PAY-04 | In-app purchases turned off | iPhone with Screen Time → Content & Privacy Restrictions → In-app Purchases: Don't Allow (sandbox account). Open the paywall, tap Subscribe. Expected: 'Purchases are turned off on this device…' instead of 'Please try again'; no crash; Restore still works. Android: a test account or profile where purchases are blocked, same expectation if Play reports 'not allowed' |
| PRIV-01 | Delete all after an interrupted Android Voice Follow take | Android 13+: start a Voice Follow take, force-stop the app from system settings mid-take (or `adb shell am kill`), reopen. Then Settings › Privacy › Delete all my data. Expected: `adb shell run-as <package> ls cache` shows no `temp_*.pcm`; the recovered take is gone after Delete all; a later normal take still has sound |

Cross-references: the quick device runs use these IDs. `iphone-first-test-he.md` covers PROD-01,
TRIAL-01, PAY-01 and (with an iPad) IPAD-01; `device-smoke-25min-he.md` lists what it leaves to this
plan (iPad, the 10-take limit, purchases). Results go in `device-matrix.md`.

## 2. Unit coverage map
aligner (15), voiceFollowController (3), scrollModel (6), captions (27), longTake (14), burnIn (2), transcription service (4), entitlements (11),
recordingMachine (7), studio (6), remoteKeys (14 + bridge 2), repositories (7), i18n (3); server handler/prompts/validation/
entitlements (16).

## 3. Voice Follow measurement protocol
Scripts: 3 lengths (60 / 300 / 1,500 words). Speakers: ≥ 5 incl. non-native accents. Conditions:
quiet, café noise (~60 dBA), AirPods, wired lav, built-in mic. Speech: normal, fast (~190 WPM), slow,
with 3 scripted ad-libs, one skipped paragraph, one repeated sentence. Record screen + log
`VoiceFollowSnapshot` with timestamps; compute: lag in words, false scrolls, backward jumps, recovery
time after skip/silence, battery % per 10 min. Define thresholds from the first baseline run.
