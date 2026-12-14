# iOS Simulator: caption burn-in crash (research note, B118)

Written 2026-12-14. **Status: the cause is not proven.** Everything below the "Hypotheses" heading is
unproven. Caption burn-in is OFF in the production build (founder decision 2026-12-13), so this does
not affect the launch build. **Burn-in on a real iPhone has never been tested**; this note cannot say
whether it works there.

## What was observed (CI evidence)

The media self-test (`src/services/mediaSelfTest.ts`, Maestro flow 16) runs the real native burn-in
(`PromptlyMedia.burnInCaptions`) on a bundled 2-second clip. On the iOS Simulator in CI the app crashed
during that step in three promptly-ci runs before the step was skipped there:

| Run | Commit | Job | What the log shows |
|---|---|---|---|
| 48179405554 | d1e9d2f | ios (147878005010) | flow 16: "App crashed (SIGTRAP)"; no parsed crash report yet |
| 48206732908 | bc17a5b | ios (147973469017) | crash report `Promptly-2026-12-09-022345.ips`, parsed by `.github/scripts/ips-summary.py`; the app's own report stops at "(running: burnIn)" |
| 48207426982 | cd99163 | ios (148001693311) | same crash, report `Promptly-2026-12-09-040050.ips` |

Environment from the job logs: runner image `macos-26-arm64`, Xcode 26.6, simulator "iPhone 17 Pro -
iOS 26.5". The logs were read with `gh api repos/hvkh22-sudo/borderpixel/actions/jobs/<id>/logs`.

Crash report summary (run 48206732908; run 48207426982 has the identical 33-frame stack, on thread 14
instead of thread 1, same thread name):
- `EXC_BREAKPOINT` / `SIGTRAP`, `asiSignatures: ["API Misuse"]`.
- Crashing thread: `com.apple.coremedia.basicvideocompositor.output`.
- Top frames, innermost first: `libxpc _xpc_api_misuse`, `_xpc_shmem_create_with_prot`,
  `IOSurface _ioSurfaceClientCreate`, `IOSurfaceCreate`, `QuartzCore CA::Render::Image::retain_iosurface()`,
  `CA::OGL::GLESContext::retain_image`, `CA::OGL::GLESContext::bind_image_impl`,
  `CA::OGL::render_contents_background`, several `CA::OGL::render_layers` / `LayerNode::apply` frames,
  `-[CARenderer render]`, `MediaToolbox FigCoreAnimationRendererCopyPixelBufferAtTime`,
  `FigVCPCoreAnimationPostProcessorCopyPixelBufferAtTime`, then libdispatch worker frames.
- **No frame from Promptly code or from React Native** is on the crashing thread. The trap is raised by
  libxpc when IOSurface asks it for shared memory, while Core Animation's `CA::OGL` (OpenGL ES) renderer
  draws the caption layer tree for the video compositor.

What the app does on that path (`modules/promptly-media/ios/PromptlyMediaModule.swift`, `burnIn`): an
`AVMutableComposition`, an `AVMutableVideoComposition` whose `animationTool` is
`AVVideoCompositionCoreAnimationTool(postProcessingAsVideoLayer:in:)`, a parent `CALayer` with the video
layer and one container `CALayer` per cue (optional background colour and corner radius) holding a
`CATextLayer` (`contentsScale = 1`), visibility driven by a discrete `CAKeyframeAnimation` on opacity
with `beginTime = AVCoreAnimationBeginTimeAtZero` and `isRemovedOnCompletion = false`, exported by
`AVAssetExportSession` with `AVAssetExportPresetHighestQuality`.

Since commit 0911601 (2026-12-09) the self-test skips the burn-in when the native constant
`isSimulator` is true (`#if targetEnvironment(simulator)`) and reports "SKIP burnIn", which is never
counted as a pass. The mux is still exercised on the simulator. Example: promptly-ci run 49214478754
on 76bb7a5, job ios-e2e (151417782277): "self-test flow exit: 0", "SKIP burnIn: iOS Simulator: not run
(Apple renderer crash)", host check PASS for the mux (shown size 360x640, beep at 700 ms, old audio
removed). On the Android emulator the burn-in itself runs and passes (`QUALITY_CHECKLIST.md`, "Night
2026-12-08/09 additions").

## Public Apple sources read for this note

developer.apple.com was reachable from this environment on 2026-12-14. Read:
1. **AVVideoCompositionCoreAnimationTool** (AVFoundation documentation,
   `developer.apple.com/documentation/avfoundation/avvideocompositioncoreanimationtool`). It says
   animations are interpreted on the video's timeline, so: set `beginTime` to
   `AVCoreAnimationBeginTimeAtZero` rather than 0, set `isRemovedOnCompletion` to false, and avoid layers
   associated with `UIView` objects. The app's layer tree follows all three (plain `CALayer` and
   `CATextLayer`, no views). The page says nothing about the Simulator.
2. **Developing Metal apps that run in Simulator** (Metal documentation,
   `developer.apple.com/documentation/metal/developing-metal-apps-that-run-in-simulator`). It says
   Simulator does not try to simulate the device's GPU but translates calls to the host Mac's GPU, may
   support fewer features or different limits than an Apple GPU, and that frameworks built on Metal
   such as Core Animation get hardware acceleration in Simulator. It recommends testing on real
   devices for the final rendering path.
3. **Running your app on simulated or physical devices** (Xcode documentation,
   `developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices`). It says
   simulators "don't replicate the performance or features of a physical device", some
   hardware-specific features might not be available, and to verify that an app runs as intended you
   run it on physical devices.

Not readable: the Apple Developer Forums threads cited in `docs/launch/report-2026-12-09-he.md`
(`developer.apple.com/forums/thread/133681` and `/694477`) redirect to a "verify human" page from this
environment, so their content was not read for this note and nothing here relies on them.

None of these sources describes this crash. They support only the general point that Simulator
rendering differs from a device and that a device test is the evidence that counts.

## Hypotheses (all unproven)

- **H1. A Simulator-only rendering path.** The crashing stack is Core Animation's `CA::OGL` (OpenGL ES)
  renderer inside `CARenderer`, driven by MediaToolbox for the video compositor. Source 2 says Core
  Animation uses Metal in Simulator; this offline `CARenderer` path evidently used `CA::OGL` here, and
  the trap is in IOSurface shared-memory creation, which is a host-dependent service. If this path
  differs on a device, the crash may not happen on an iPhone. Not shown: nothing here proves which
  renderer a device uses for `AVVideoCompositionCoreAnimationTool`.
- **H2. The CI host.** The crash was only seen on GitHub's hosted `macos-26-arm64` runner image. If that
  host is virtualized (not checked in GitHub's documentation from here), IOSurface creation over XPC may
  fail there where it would not on a physical Mac. Not tested: the self-test was never run on a local
  Mac Simulator.
- **H3. A runtime regression.** Only one combination was seen (Xcode 26.6, iOS 26.5 simulator). Another
  simulator runtime might behave differently. Not tested.
- **H4. Something in the app's layer tree.** The trap is under `render_contents_background`, i.e. while
  binding a layer's contents image. A `CATextLayer` with an attributed string is ordinary
  Core Animation use and follows source 1, so this seems less likely, but it is not ruled out and would
  matter on a device too.

## How each could be tested (none done)

1. **Device test (decisive for launch, if burn-in ever returns):** run Settings › Diagnostics › media
   self-test on a real iPhone from a build with burn-in on (an internal `preview` build). Needs a signed
   build (backlog F2) and a phone (F12). A PASS there with captions visible in `burnin.mp4` settles the
   question for that device; H1-H3 then matter only for CI coverage.
2. Run flow 16 on a local Mac Simulator (not a CI VM): separates H2 from H1/H3.
3. Run flow 16 on another simulator runtime in CI (non-gating): tests H3.
4. A minimal burn-in with a single plain `CALayer` (no text) in the self-test on the simulator:
   narrows H4. This would be a temporary diagnostic, never shipped.

Possible design option if a device shows the same crash: render captions without
`AVVideoCompositionCoreAnimationTool`, for example with a custom `AVVideoCompositing` compositor. Not
researched further or implemented; it would be a native change that needs a phone to confirm.

## What CI proves today, and what it does not

- Proves: on the iOS Simulator the mux runs and its output passes the host checks; the burn-in is
  skipped there and reported as SKIP, never as PASS.
- Does not prove: anything about iOS burn-in output on any device or simulator. The crash cause above is
  a reading of three crash logs, not a confirmed diagnosis.
