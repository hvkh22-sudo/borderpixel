# Segmented recording for crash safety: research note (B120)

Status: **research only. Implementing anything here is a founder decision (F19).** Nothing in the app
changed for this note. Written 2026-12-14 against react-native-vision-camera 5.2.3 as installed
(`node_modules/react-native-vision-camera`), plus the public docs and issues cited at the end.
Source of the item: `DEVELOPMENT_PLAN.md`, "Candidate P1 work": "Segmented recording for crash safety
(VisionCamera persistent recorder evaluation)".

## The question

Can a take survive a hard stop of the app in the middle of recording: a crash, the OS killing the app
for memory, the user swiping it away from the app switcher, or the battery dying? Today the app
records straight into `documents/recordings/take_<uuid>` (`.mov` on iOS since 2026-12-25, see option 1;
`.mp4` on Android), and orphan recovery registers any file
it finds there on the next launch (see `recording-reliability.md`). A file without a finished index,
though, may not play. Recovery then registers a take that cannot be watched.

What is already covered without segmentation (from `recording-reliability.md`): going to the
background, phone calls and Siri, camera errors, low storage and size limits all *stop* the take
cleanly, so the file is finalized. The gap is only the abrupt stop where no native "finish" code runs.

## What the platforms do with an unfinished file

| Platform and path | Container behaviour when the process dies mid-take | Source |
|---|---|---|
| iOS, default VisionCamera output (`AVCaptureMovieFileOutput`, what Promptly uses) | Apple: a QuickTime movie without a sample table is unreadable; `movieFragmentInterval` (default **10 s**) writes movie fragments so an unfinished file "is still usable (up to the point where the last fragment was written)". VisionCamera does not change this property (no `movieFragmentInterval` anywhere in its iOS source), so the default applies. | [Apple: movieFragmentInterval][apple-mfi], [Apple: AVCaptureMovieFileOutput][apple-mfo] |
| iOS, same output with an `.mp4` file (what Promptly did until 2026-12-25) | **Unclear.** Apple documents fragments for QuickTime movie files. A widely cited Stack Overflow answer says `.mp4` is "an extension that doesn't support fragment writing" and suggests `.mov`. No Apple statement either way was found. So mp4 takes may get **no** fragment protection. Developers also report that `.mp4` files longer than one fragment interval (10 s) come out **without sound**, and that `.mov` or turning fragments off fixes it. | [Stack Overflow answer (mirror)][so-mov] |
| iOS, VisionCamera "persistent recorder" (`enablePersistentRecorder: true`) | Switches to `AVCaptureVideoDataOutput` + `AVAssetWriter` (`HybridFrameRecorder.swift`). That writer sets `shouldOptimizeForNetworkUse = false` and no `movieFragmentInterval`, so it writes no fragments. **Not crash-safer**; its purpose is to keep recording while switching cameras. | VisionCamera `CameraVideoOutput.nitro.ts` (5.0.11 on [unpkg][vc-spec]), `ios/Hybrid Objects/HybridCameraFactory.swift` |
| Android, VisionCamera on CameraX `Recorder` (default and persistent) | CameraX writes a regular MP4 with the index (moov) at the end. No public CameraX option for fragmented output was found. CameraX developers report missing-moov files when the app is killed before finalization, and the reply in that thread is that little can be done once the process is gone. `asPersistentRecording()` only means the recording survives lifecycle events and camera rebinding. It does not change the file format. | [CameraX group: killing the app before finalization][cx-kill], [CameraX: PendingRecording.asPersistentRecording][cx-persist], [CameraX video capture architecture][cx-arch] |

Conclusion on "persistent recorder": the name is misleading for this purpose. In VisionCamera 5,
"persistent" means *keeps recording across a camera switch*. It does nothing for crash safety on
either platform, and the iOS docs warn it uses "a different, buffered pipeline" with overhead
([VisionCamera video output docs][vc-docs], [VideoOutputOptions][vc-opts]).

## What VisionCamera 5 offers for building segments

From `src/specs/outputs/Recorder.nitro.ts` (installed 5.2.3) and the v5 docs:

- One `Recorder` records one file and cannot be reused. A new segment means a new
  `videoOutput.createRecorder(...)` and `startRecording(...)`.
- `RecorderSettings.maxDuration` / `maxFileSize` end a recording with `onRecordingFinished(path,
  'max-duration-reached')`. The spec says the reason exists so the caller can "chain a follow-up
  recording". So rolling to a new file every N seconds is supported in JS.
- There is no gapless hand-over. The next recorder starts only after the previous one is finished
  (one movie file output per session on iOS; one active recording per CameraX `Recorder`). Expect a
  short gap at each boundary (frames and audio lost while the next file opens). Its length has to be
  measured on devices. No public number was found.
- `pauseRecording()` / `resumeRecording()` exist but write one file, so they do not help. (On iOS the
  persistent path had pause and resume A/V bugs, fixed in v4 by a `TrackTimeline` helper:
  [issue #2790][vc-2790]. The same helper is in v5's `ios/Hybrid Objects/Recording/`.)

## Options

| # | Option | What it buys | Effort | Main risks |
|---|---|---|---|---|
| 0 | Do nothing; keep orphan recovery | Clean stops already finalize. Hard kills may leave an unplayable "recovered" take. | none | A real user losing a long take to a crash (unknown frequency; no field data yet). |
| 1 | iOS: record `.mov` instead of `.mp4` (`fileType: 'mov'`) so the default 10 s movie fragments apply | iOS hard kill keeps everything up to the last fragment (≤ 10 s lost), **if** the claim above holds on current iOS. One recorder, no stitching, no gaps. | S (½–1 day): the option, file name, and checks that every reader accepts `.mov` (orphan recovery and sidecar matching in `services/files.ts` already accept `.mov`; also check Photos save, share sheet, `getVideoInfo`, burn-in input, the iOS "separate" mux path, and the SRT export name). | Unverified until a device test (kill the app mid-take, relaunch, play the recovered take). Some upload targets prefer `.mp4`; shared files keep the `.mov` container unless remuxed. A forum report that fragments caused missing audio in some setups ([Apple forums][apple-frag-audio]) has to be ruled out on the device. Does nothing for Android. |
| 2 | Rolling segments in JS (both platforms): `maxDuration` of e.g. 30–60 s, chain a new recorder on `'max-duration-reached'`, stitch on finalize | A hard kill loses at most the open segment. | L (4–7 days plus device rounds): session state machine for N files per take; new native `concatSegments` in `modules/promptly-media` (AVMutableComposition on iOS, MediaExtractor + MediaMuxer on Android); Voice Follow offsets per segment (the Android audio path already muxes recognizer WAVs at offsets); orphan recovery that groups segments by take; DB and storage accounting; tests for every race in `recordingSession.ts`. | Gaps or clicks at every boundary in a creator's video (the core product). A/V drift across boundaries. Stitch failure or low storage at finalize needs 2× space briefly. More moving parts in the most fragile code path. Each item needs real-phone checks on both platforms. |
| 3 | Custom fragmented writer (fork VisionCamera or add a native recorder: AVAssetWriter with `movieFragmentInterval` on iOS, fragmented MP4 muxer on Android) | Kill-safe single file on both platforms, no gaps. | XL (weeks): owning a native recorder on two platforms. | Maintenance burden on every VisionCamera and OS upgrade. Against the "focused, polished v1" decision. |
| 4 | Repair on recovery (rebuild the index of an unfinished file, "untrunc"-style) | Could save files that options 0–2 cannot. | XL; needs a reference file and per-codec work. | Fragile. No suitable maintained library within the no-new-dependency rule. |

## Recommendation

1. **Before launch: no segmentation.** Keep option 0. Its remaining gap (hard kill mid-take) is
   rare compared with the clean-stop cases already handled, and option 2 adds gaps to every long take
   to protect against it.
2. **First measure, on phones** (already on the device list in `recording-reliability.md`, "Needs
   device verification"): on iOS and Android, start a 60 s take, kill the app from the switcher at
   about 40 s, relaunch, and try to play the recovered take. Record the result in
   `QUALITY_CHECKLIST.md`. On iOS, repeat once with a `.mov` build (Diagnostics or a dev build) to
   test option 1.
3. **Option 1 is done (2026-12-25), before any device test**, because of the lost-sound reports above:
   a silent take would break the core promise, and `.mov` is what the iPhone's own camera writes. Shared
   takes are `.mov` files on iOS; captioned exports and merged takes stay `.mp4`. Not tested on a phone.
4. **Option 2 only with evidence:** for example, support reports or diagnostics showing recovered takes
   that do not play, especially on Android. Plan it then as its own milestone with device testing.
   Options 3 and 4 are not recommended for v1.

Founder decision needed (**F19**): whether to schedule step 2 (device test, no code), and later
option 2 (rolling segments). "Take mode" (line-by-line recording with
stitching, also in F19) would reuse the stitching from option 2. If both are wanted, build the
native concat once.

## Effort and risk summary

- Option 1: done; needs one device test (a take longer than 10 s has sound to its end).
- Option 2: L, medium-high risk to recording quality, both platforms, needs several device rounds.
- Everything here: **not tested on a device**. The container behaviour above is from Apple's and
  Google's documentation, community reports and VisionCamera's source, not from a run of this app.

## Sources

- `apple-mfi`: Apple, `AVCaptureMovieFileOutput.movieFragmentInterval`:
  https://developer.apple.com/documentation/avfoundation/avcapturemoviefileoutput/moviefragmentinterval
- `apple-mfo`: Apple, `AVCaptureMovieFileOutput` ("records video and audio to a QuickTime movie file"):
  https://developer.apple.com/documentation/avfoundation/avcapturemoviefileoutput
- `apple-frag-audio`: Apple Developer Forums, fragment writing and AVAssetWriter reports:
  https://developer.apple.com/forums/thread/74600
- `so-mov`: Stack Overflow answer on `.mp4` vs `.mov` and fragment writing (mirror):
  https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/a/38666844
- `vc-docs`: VisionCamera v5 docs, The Video Output: https://visioncamera.margelo.com/docs/video-output
- `vc-opts`: VisionCamera v5 API, `VideoOutputOptions`:
  https://visioncamera.margelo.com/api/react-native-vision-camera/interfaces/VideoOutputOptions
- `vc-spec`: VisionCamera `CameraVideoOutput.nitro.ts` (5.0.11):
  https://app.unpkg.com/react-native-vision-camera@5.0.11/files/src/specs/outputs/CameraVideoOutput.nitro.ts
- `vc-2790`: VisionCamera issue #2790, iOS pause and resume audio/video segments (fixed by PR #2948):
  https://github.com/mrousavy/react-native-vision-camera/issues/2790
- `cx-persist`: Android, `PendingRecording.asPersistentRecording()`:
  https://developer.android.com/reference/androidx/camera/video/PendingRecording
- `cx-arch`: Android, CameraX video capturing architecture:
  https://developer.android.com/training/camerax/video-capture
- `cx-kill`: CameraX developers group, "Killing the app before video capture finalization is complete?":
  https://groups.google.com/a/android.com/g/camerax-developers/c/mb6lBj0KFDg

Reading notes: visioncamera.margelo.com and groups.google.com could not be fetched from this
environment (network policy). Their content above comes from search-result summaries and the
installed package source, which are the same API. The installed source was read directly.

[apple-mfi]: https://developer.apple.com/documentation/avfoundation/avcapturemoviefileoutput/moviefragmentinterval
[apple-mfo]: https://developer.apple.com/documentation/avfoundation/avcapturemoviefileoutput
[apple-frag-audio]: https://developer.apple.com/forums/thread/74600
[so-mov]: https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/a/38666844
[vc-docs]: https://visioncamera.margelo.com/docs/video-output
[vc-opts]: https://visioncamera.margelo.com/api/react-native-vision-camera/interfaces/VideoOutputOptions
[vc-spec]: https://app.unpkg.com/react-native-vision-camera@5.0.11/files/src/specs/outputs/CameraVideoOutput.nitro.ts
[vc-2790]: https://github.com/mrousavy/react-native-vision-camera/issues/2790
[cx-persist]: https://developer.android.com/reference/androidx/camera/video/PendingRecording
[cx-arch]: https://developer.android.com/training/camerax/video-capture
[cx-kill]: https://groups.google.com/a/android.com/g/camerax-developers/c/mb6lBj0KFDg
