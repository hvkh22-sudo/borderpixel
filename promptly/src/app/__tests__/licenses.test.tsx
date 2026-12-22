/* Settings › Open-source licenses, and the generated notices staying in step with package.json. */
import { fireEvent, screen } from '@testing-library/react-native';
import { I18nManager, StyleSheet, type StyleProp, type TextStyle } from 'react-native';

import { renderScreen, unnamedControls } from './testUtils';
import notices from '../../generated/licenses.json';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));

const pkg = require('../../../package.json') as { dependencies: Record<string, string> };

describe('generated open-source notices', () => {
  it('lists every direct dependency at its installed version (re-run scripts/licenses.js after an update)', () => {
    const listed = new Map(notices.packages.map((p) => [p.name, p.version]));
    for (const name of Object.keys(pkg.dependencies)) {
      const installed = (require(`${name}/package.json`) as { version: string }).version;
      expect([name, listed.get(name)]).toEqual([name, installed]);
    }
  });

  it('has a license text for every package, with no copyleft-only license', () => {
    for (const p of notices.packages) {
      const text = p.textId ? (notices.texts as Record<string, string>)[p.textId] : undefined;
      expect([p.name, (text ?? '').length > 50]).toEqual([p.name, true]);
      expect(p.license).not.toMatch(/^(A?GPL|SSPL)/);
    }
  });
});

describe('Licenses screen', () => {
  it('lists packages and opens a license text on tap', async () => {
    const Licenses = require('../settings/licenses').default;
    await renderScreen(<Licenses />);
    expect(screen.getByText(/open-source packages/)).toBeTruthy();
    expect(screen.queryByTestId('license-text')).toBeNull();
    // Announced as a disclosure (expanded / collapsed), not as a selected choice (code review #5).
    expect(screen.getByTestId('license-react-native').props.accessibilityState).toEqual({ expanded: false });
    await fireEvent.press(screen.getByTestId('license-react-native'));
    expect(screen.getByTestId('license-text')).toHaveTextContent(/MIT License/);
    expect(screen.getByTestId('license-react-native').props.accessibilityState).toEqual({ expanded: true });
    await fireEvent.press(screen.getByTestId('license-react-native'));
    expect(screen.queryByTestId('license-text')).toBeNull();
    expect(unnamedControls()).toEqual([]);
  });
});

// B26: native libraries linked by CocoaPods / Gradle are listed too, with their copyright line.
describe('Licenses screen, native libraries', () => {
  it('lists RevenueCat, React Native\'s C++ libraries, Media3 and CameraX', async () => {
    const Licenses = require('../settings/licenses').default;
    await renderScreen(<Licenses />);
    for (const name of ['RevenueCat iOS SDK', 'RevenueCat Android SDK', 'Folly', 'Boost', 'glog', '{fmt}', 'AndroidX Media3', 'AndroidX CameraX'])
      expect(screen.getByTestId(`license-${name}`)).toBeTruthy();
  });

  it('shows the copyright line with a shared license text', async () => {
    const Licenses = require('../settings/licenses').default;
    await renderScreen(<Licenses />);
    await fireEvent.press(screen.getByTestId('license-AndroidX Media3'));
    expect(screen.getByTestId('license-copyright')).toHaveTextContent('Copyright (C) The Android Open Source Project');
    expect(screen.getByTestId('license-text')).toHaveTextContent(/Apache License/);
    expect(unnamedControls()).toEqual([]);
  });
});

// License texts are English: they sit on the physical left in every UI language. <Text> swaps
// 'left'/'right' in an RTL layout, so a Hebrew or Arabic UI needs textAlign 'right' to stay left.
describe('Licenses screen, text alignment', () => {
  const styleOf = (testID: string) =>
    StyleSheet.flatten(screen.getByTestId(testID).props.style as StyleProp<TextStyle>);

  afterEach(() => jest.restoreAllMocks());

  async function openMedia3() {
    const Licenses = require('../settings/licenses').default;
    await renderScreen(<Licenses />);
    await fireEvent.press(screen.getByTestId('license-AndroidX Media3'));
  }

  it('keeps the English texts on the physical left in an RTL UI', async () => {
    jest.replaceProperty(I18nManager, 'isRTL', true);
    await openMedia3();
    expect(styleOf('license-copyright')).toMatchObject({ writingDirection: 'ltr', textAlign: 'right' });
    expect(styleOf('license-text')).toMatchObject({ writingDirection: 'ltr', textAlign: 'right' });
  });

  it('keeps the plain left alignment in an LTR UI', async () => {
    jest.replaceProperty(I18nManager, 'isRTL', false);
    await openMedia3();
    expect(styleOf('license-copyright')).toMatchObject({ writingDirection: 'ltr', textAlign: 'left' });
    expect(styleOf('license-text')).toMatchObject({ writingDirection: 'ltr', textAlign: 'left' });
  });
});
