/* Unknown camfident:// paths (B50): the app's own not-found screen, not Expo Router's "Unmatched Route". */
import { fireEvent, screen } from '@testing-library/react-native';

import { setLanguage } from '../../localization/i18n';
import { renderScreen, unnamedControls } from './testUtils';

const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockDismissTo = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    replace: (...a: unknown[]) => mockReplace(...a),
    push: (...a: unknown[]) => mockPush(...a),
    dismissTo: (...a: unknown[]) => mockDismissTo(...a),
    back: jest.fn(),
  },
  Stack: { Screen: () => null },
}));

afterEach(() => {
  setLanguage('en');
  mockReplace.mockClear();
  mockPush.mockClear();
  mockDismissTo.mockClear();
});

describe('+not-found', () => {
  it('says the link leads nowhere and returns to the existing Home', async () => {
    const NotFound = require('../+not-found').default;
    await renderScreen(<NotFound />);
    expect(screen.getByTestId('notfound-title')).toHaveTextContent('Page not found');
    expect(screen.getByText('This link doesn’t lead anywhere in the app.')).toBeTruthy();
    expect(screen.queryByText(/Unmatched Route/)).toBeNull();
    await fireEvent.press(screen.getByTestId('notfound-home'));
    // dismissTo pops back to the Home under the link (replacing only when there is none), so Back
    // from Home neither returns to the dead link nor shows a second Home (see notFoundNavigation).
    expect(mockDismissTo).toHaveBeenCalledWith('/');
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
    expect(unnamedControls()).toEqual([]);
  });

  it('is translated (Hebrew)', async () => {
    setLanguage('he');
    const NotFound = require('../+not-found').default;
    await renderScreen(<NotFound />);
    expect(screen.getByTestId('notfound-title')).toHaveTextContent('הדף לא נמצא');
    expect(screen.getByTestId('notfound-home')).toHaveTextContent('למסך הבית');
  });
});
