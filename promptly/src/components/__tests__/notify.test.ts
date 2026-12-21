/**
 * notify() shows a one-button notice whose button is localized: Android would otherwise show
 * react-native's English default "OK" in every language.
 */
import { Alert } from 'react-native';

import { setLanguage } from '../../localization/i18n';
import { notify } from '../notify';

let alert: jest.SpyInstance;

beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  alert.mockRestore();
  setLanguage('en');
});

it('shows the message alone as the alert title, like Alert.alert(message)', () => {
  notify('Saved');
  expect(alert).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledWith('Saved', undefined, [{ text: 'OK' }]);
});

it('shows a title above the message, like Alert.alert(title, message)', () => {
  notify('Your file was saved.', 'Saved');
  expect(alert).toHaveBeenCalledWith('Saved', 'Your file was saved.', [{ text: 'OK' }]);
});

it('labels the button in the current language', () => {
  setLanguage('he');
  notify('x');
  expect(alert).toHaveBeenLastCalledWith('x', undefined, [{ text: 'אישור' }]);
  setLanguage('ar');
  notify('x');
  expect(alert).toHaveBeenLastCalledWith('x', undefined, [{ text: 'حسنًا' }]);
  setLanguage('es');
  notify('x');
  expect(alert).toHaveBeenLastCalledWith('x', undefined, [{ text: 'Aceptar' }]);
});
