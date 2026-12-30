/* Wide screens (iPad, landscape): content and footer keep to the centered readable column. */
import { screen } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Dimensions, StyleSheet, Text } from 'react-native';

import { renderScreen } from '../../app/__tests__/testUtils';
import { readable, spacing } from '../../theme/tokens';
import { Screen } from '../Screen';

type Node = { props: { style?: unknown; contentContainerStyle?: unknown }; parent: Node | null };
type Style = Record<string, unknown>;
const flat = (style: unknown) => (StyleSheet.flatten(style as never) ?? {}) as Style;
/** Style of the nearest ancestor that sets a maxWidth (the column), or {} when none does. */
const column = (n: Node | null): Style => (!n ? {} : 'maxWidth' in flat(n.props.style) ? flat(n.props.style) : column(n.parent));
/** Style of the content of the nearest scroll view. */
const scrollContent = (n: Node | null): Style => (!n ? {} : n.props.contentContainerStyle ? flat(n.props.contentContainerStyle) : scrollContent(n.parent));

const original = Dimensions.get('window');
const setWidth = (width: number) => Dimensions.set({ window: { ...original, width }, screen: { ...original, width } });
afterEach(() => Dimensions.set({ window: original, screen: original }));

const show = () =>
  renderScreen(
    <Screen footer={<Text testID="foot">f</Text>}>
      <Text testID="body">b</Text>
    </Screen>,
  );

it('centers scroll content on an iPad with side padding, not with a narrow container', async () => {
  setWidth(1024);
  await show();
  const content = scrollContent(screen.getByTestId('body') as unknown as Node);
  // 720 wide including its own padding, the same column as the footer.
  expect(content.paddingHorizontal).toBe((1024 - readable.maxWidth) / 2 + spacing.lg);
  expect(content).not.toHaveProperty('maxWidth');
  expect(content).not.toHaveProperty('alignSelf');
  expect(column(screen.getByTestId('foot') as unknown as Node)).toMatchObject({ maxWidth: readable.maxWidth, alignSelf: 'center', width: '100%' });
});

it('leaves phones in portrait unaffected', async () => {
  setWidth(440);
  await show();
  expect(scrollContent(screen.getByTestId('body') as unknown as Node).paddingHorizontal).toBe(spacing.lg);
});

// iOS pins the content of a right-to-left ScrollView to the edge, so a narrow content container sits at
// the right of a Hebrew or Arabic iPad (see useReadableGutter).
it('no scroll content container uses the readable column style', () => {
  const src = join(__dirname, '..', '..');
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.includes('__tests__'));
  let checked = 0;
  for (const f of files) {
    const text = readFileSync(join(src, f), 'utf8');
    for (const [, value] of text.matchAll(/contentContainerStyle=\{(.*)\}/g)) {
      for (const [, name] of value!.matchAll(/styles\.(\w+)/g)) {
        const rule = new RegExp(`^  ${name}: \\{.*$`, 'm').exec(text)?.[0] ?? '';
        expect(`${f} ${rule}`).not.toMatch(/readable|maxWidth|alignSelf/);
        checked += 1;
      }
      expect(`${f} ${value}`).not.toMatch(/\breadable\b/);
    }
  }
  expect(checked).toBeGreaterThanOrEqual(8);
});
