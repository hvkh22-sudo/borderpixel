/* Global mocks for screen render tests: native modules unavailable in Node. */
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(() => Promise.resolve()) }));
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(() => Promise.resolve('')),
  hasStringAsync: jest.fn(() => Promise.resolve(false)),
}));
jest.mock('expo-store-review', () => ({
  isAvailableAsync: jest.fn(() => Promise.resolve(false)),
  requestReview: jest.fn(() => Promise.resolve()),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en', languageTag: 'en-US' }] }));
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: {
    isRecognitionAvailable: () => true,
    supportsRecording: () => true,
    // jest.fn so a test can turn the on-device recognizer off (mockReturnValue); true by default.
    supportsOnDeviceRecognition: jest.fn(() => true),
    getPermissionsAsync: () => Promise.resolve({ granted: true }),
    getSupportedLocales: () => Promise.resolve({ locales: [], installedLocales: [] }),
    addListener: () => ({ remove() {} }),
  },
  AVAudioSessionCategory: {},
  AVAudioSessionCategoryOptions: {},
  AVAudioSessionMode: {},
  AudioEncodingAndroid: { ENCODING_PCM_16BIT: 2 },
}));
jest.mock('react-native-purchases', () => ({
  __esModule: true,
  default: { configure: jest.fn(), PURCHASES_ERROR_CODE: {} },
  LOG_LEVEL: { WARN: 'WARN' },
}));
// Screens import the Ionicons family alone (@expo/vector-icons/Ionicons): the package root pulls every
// icon family and its font into the app.
jest.mock('@expo/vector-icons/Ionicons', () => {
  const React = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  const Ionicons = ({ name }: { name: string }) => React.createElement(Text, null, `icon:${name}`);
  Ionicons.glyphMap = {};
  return { __esModule: true, default: Ionicons };
});
// Gesture Handler binds to the Reanimated UI runtime on import; there is no UI runtime under Jest.
jest.mock('react-native-worklets', () => ({
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => ({}),
}));
// expo-audio (mic check): inert recorder; src/app/__tests__/micCheck.test.tsx installs a scriptable one.
jest.mock('expo-audio', () => ({
  RecordingPresets: { LOW_QUALITY: {}, HIGH_QUALITY: {} },
  useAudioRecorder: () => ({
    id: 'rec',
    uri: null,
    isRecording: false,
    prepareToRecordAsync: () => Promise.resolve(),
    record: () => undefined,
    stop: () => Promise.resolve(),
    getStatus: () => ({}),
    getCurrentInput: () => Promise.reject(new Error('no input')),
  }),
  requestRecordingPermissionsAsync: () => Promise.resolve({ granted: false, canAskAgain: true }),
  getRecordingPermissionsAsync: () => Promise.resolve({ granted: false, canAskAgain: true }),
  setAudioModeAsync: () => Promise.resolve(),
  setIsAudioActiveAsync: () => Promise.resolve(),
}));
// Screens render without a navigator in tests: removal prevention is recorded, not wired to navigation.
// Like the real hook, it returns a `disablePrevention` function (a no-op here).
jest.mock('expo-router/react-navigation', () => ({
  ...jest.requireActual('expo-router/react-navigation'),
  usePreventRemove: jest.fn(() => () => {}),
}));

// The app starts with analytics off until settings load; screen tests assert the events they emit.
require('./src/services/analytics').setAnalyticsEnabled(true);

// Screens read the bottom inset with useSafeAreaInsets(), which throws outside a SafeAreaProvider (the
// root layout provides it in the app). The library's mock returns zero insets without a provider; a
// test sets insets by wrapping the screen in <SafeAreaProvider initialMetrics={...}>.
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

// The preset's TextInput mock has focus/blur/clear but not setSelection, which the real component has.
// Screens call it to put the native caret after a programmatic edit; a test spies on the prototype.
// requireActual skips only the index; TextInput itself still resolves to the preset's mock.
const { TextInput: MockTextInput } = jest.requireActual('react-native');
if (typeof MockTextInput.prototype.setSelection !== 'function') MockTextInput.prototype.setSelection = jest.fn();
