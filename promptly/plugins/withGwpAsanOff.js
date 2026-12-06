// Turns off GWP-ASan for the app (android:gwpAsanMode="never" on <application>).
//
// Why: Android samples a few allocations of some app launches with GWP-ASan. When one of those
// allocations is freed by Hermes while it runs on its own stack (hoost_make_fcontext), GWP-ASan's
// frame-pointer backtrace walks off that stack and the app dies with SIGSEGV at start.
// Seen in CI (Android 14 emulator, run 47614412110, flow 15): the tombstone shows
// android_unsafe_frame_pointer_chase <- gwp_asan RecordBacktrace <- GuardedPoolAllocator::deallocate
// <- libhermesvm.so ... hoost_make_fcontext, two seconds after launch. Upstream: facebook/hermes
// issue 1873. The Hermes we ship (260318099.0.4, React Native 0.88.0) still crashed this way.
//
// Cost: the app loses Android's sampled memory-error detection, a diagnostic aid. Remove this
// plugin once a React Native / Hermes release with the fix has been verified.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withGwpAsanOff(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) throw new Error('withGwpAsanOff: AndroidManifest has no <application>');
    app.$ = { ...app.$, 'android:gwpAsanMode': 'never' };
    return cfg;
  });
};
