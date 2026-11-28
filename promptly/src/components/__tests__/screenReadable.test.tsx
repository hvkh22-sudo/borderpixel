/* Wide screens (iPad, landscape): content and footer keep to the centered readable column. */
import { screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { readable } from '../../theme/tokens';
import { Screen } from '../Screen';

type Node = { props: { style?: unknown; contentContainerStyle?: unknown }; parent: Node | null };
// A ScrollView's column is its contentContainerStyle.
const flat = (n: Node) => (StyleSheet.flatten((n.props.contentContainerStyle ?? n.props.style) as never) ?? {}) as Record<string, unknown>;
/** Style of the nearest ancestor that sets a maxWidth (the column), or {} when none does. */
const column = (n: Node | null): Record<string, unknown> => (!n ? {} : 'maxWidth' in flat(n) ? flat(n) : column(n.parent));

it('caps the content and the footer at the readable width, centered', async () => {
  await renderScreen(
    <Screen footer={<Text testID="foot">f</Text>}>
      <Text testID="body">b</Text>
    </Screen>,
  );
  for (const id of ['body', 'foot']) {
    expect(column(screen.getByTestId(id) as unknown as Node)).toMatchObject({ maxWidth: readable.maxWidth, alignSelf: 'center', width: '100%' });
  }
});

it('leaves phones in portrait unaffected (readable width is wider than any phone)', () => {
  expect(readable.maxWidth).toBeGreaterThan(440);
});
