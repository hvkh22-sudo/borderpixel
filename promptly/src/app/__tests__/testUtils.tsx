/* Shared helpers for screen tests: real SQLite repositories + router mocks. */
import type { ReactElement } from 'react';
import { render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { compactDatabase } from '../../storage/maintenance';
import { migrate } from '../../storage/migrations';
import { FolderRepository, KeyValueStore, RecordingRepository, ScriptRepository } from '../../storage/repositories';
import { createTestDb } from '../../storage/__tests__/nodeSqlite';
import { ThemeProvider } from '../../theme/ThemeProvider';

/** The buttons notify() passes to Alert.alert (English): a localized OK, never Android's default. */
export const OK_BUTTON = [{ text: 'OK' }];

export async function createRepos() {
  const db = createTestDb();
  await migrate(db);
  let n = 0;
  const deps = { db, newId: () => `id${++n}`, now: () => Date.UTC(2026, 9, 20) + n };
  return {
    scripts: new ScriptRepository(deps),
    folders: new FolderRepository(deps),
    recordings: new RecordingRepository(deps),
    kv: new KeyValueStore(db),
    compact: () => compactDatabase(db),
  };
}

export function renderScreen(ui: ReactElement) {
  return render(
    <GestureHandlerRootView>
      <ThemeProvider>{ui}</ThemeProvider>
    </GestureHandlerRootView>,
  );
}

type Node = { type: unknown; props: Record<string, unknown>; children: (Node | string)[] };
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : [n.props.accessibilityLabel as string | undefined, ...n.children.map(textOf)].filter(Boolean).join(' ');
/** Controls (pressables) on screen without an accessibility role or name; [] when all are named. */
export function unnamedControls(): string[] {
  const bad: string[] = [];
  let controls = 0;
  const visit = (n: Node | string) => {
    if (typeof n === 'string') return;
    if (n.props.accessibilityElementsHidden || n.props.importantForAccessibility === 'no-hide-descendants') return;
    if (typeof n.type === 'string' && typeof n.props.onClick === 'function' && n.props.accessible !== false) {
      controls++;
      const name = ((n.props.accessibilityLabel as string | undefined) ?? textOf(n)).trim();
      const role = n.props.accessibilityRole ?? n.props.role;
      if (!name || !role) bad.push(`${String(n.props.testID ?? n.type)} role=${String(role)} name="${name}"`);
    }
    n.children.forEach(visit);
  };
  visit(screen.toJSON() as unknown as Node);
  if (controls === 0) bad.push('no controls found');
  return bad;
}

