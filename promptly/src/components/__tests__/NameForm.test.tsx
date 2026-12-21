/* A folder name made only of invisible format characters (zero-width space etc.) is empty, and one that
 * differs from an existing folder only by such characters is taken: JS \s does not match them, so the
 * name form used to accept both (a blank folder chip, or a look-alike duplicate). */
import { fireEvent, screen } from '@testing-library/react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { NameForm } from '../NameForm';

async function renderForm(onSubmit = jest.fn()) {
  await renderScreen(
    <NameForm placeholder="Name" submitLabel="Create" cancelLabel="Cancel" takenNames={['Ideas']} takenMessage="Taken" onSubmit={onSubmit} onCancel={jest.fn()} />,
  );
  return onSubmit;
}

const submitDisabled = () => screen.getByTestId('name-form-submit').props.accessibilityState?.disabled;

it('a name of only zero-width characters keeps Create disabled', async () => {
  const onSubmit = await renderForm();
  await fireEvent.changeText(screen.getByTestId('name-form-input'), '\u200B\u2060\uFEFF');
  expect(submitDisabled()).toBe(true);
  await fireEvent(screen.getByTestId('name-form-input'), 'submitEditing');
  expect(onSubmit).not.toHaveBeenCalled();
  expect(screen.queryByTestId('name-form-taken')).toBeNull();
});

it('an existing name with a zero-width space added is taken', async () => {
  const onSubmit = await renderForm();
  await fireEvent.changeText(screen.getByTestId('name-form-input'), 'Ideas\u200B');
  expect(screen.getByTestId('name-form-taken')).toBeTruthy();
  expect(submitDisabled()).toBe(true);
  await fireEvent(screen.getByTestId('name-form-input'), 'submitEditing');
  expect(onSubmit).not.toHaveBeenCalled();
});

it('submits the name without invisible characters', async () => {
  const onSubmit = await renderForm();
  await fireEvent.changeText(screen.getByTestId('name-form-input'), '\u200BHooks\u00AD');
  expect(submitDisabled()).toBe(false);
  await fireEvent.press(screen.getByTestId('name-form-submit'));
  expect(onSubmit).toHaveBeenCalledWith('Hooks');
});
