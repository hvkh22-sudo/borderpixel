/**
 * @jest-environment node
 */
/* New video › Start from a template → the script opens in the editor with the blanks counted. */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { templatesFor } from '../../features/scripts/templates';
import { setAnalyticsSink, type AnalyticsEvent } from '../../services/analytics';
import { createRepos, renderScreen } from './testUtils';

let mockRepos: Awaited<ReturnType<typeof createRepos>>;
const mockReplace = jest.fn();

jest.mock('../../services/db', () => ({ getRepositories: () => Promise.resolve(mockRepos) }));
jest.mock('expo-router', () => ({ router: { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() } }));

let events: AnalyticsEvent[] = [];
beforeEach(async () => {
  mockRepos = await createRepos();
  mockReplace.mockReset();
  events = [];
  setAnalyticsSink((e) => events.push(e));
});

it('lists every template, previews the chosen one and creates a script only on Use', async () => {
  const Templates = require('../templates').default;
  await renderScreen(<Templates />);
  for (const tpl of templatesFor('en')) expect(screen.getByTestId(`template-${tpl.id}`)).toBeTruthy();
  expect(screen.getByLabelText('Quick tip, ~30s')).toBeTruthy();

  const howTo = templatesFor('en').find((t) => t.id === 'howTo')!;
  fireEvent.press(screen.getByTestId('template-howTo'));
  // The preview shows the whole body before anything is created.
  expect(await screen.findByTestId('template-preview-body')).toHaveTextContent(howTo.body);
  expect(await mockRepos.scripts.list()).toHaveLength(0);
  expect(events.filter((e) => e.name === 'script_created')).toHaveLength(0);
  expect(mockReplace).not.toHaveBeenCalled();

  fireEvent.press(screen.getByRole('button', { name: 'Use template' }));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/scripts\//)));
  const [script] = await mockRepos.scripts.list();
  expect(script).toMatchObject({ title: 'How-to in steps', body: howTo.body });
  expect(events).toContainEqual(expect.objectContaining({ name: 'script_created', source: 'template' }));
  expect(JSON.stringify(events)).not.toMatch(/How-to|steps/);
});

it('closing the preview creates nothing and fires no script_created', async () => {
  const Templates = require('../templates').default;
  await renderScreen(<Templates />);
  fireEvent.press(screen.getByTestId('template-quickTip'));
  expect(await screen.findByTestId('template-preview-body')).toBeTruthy();
  fireEvent.press(screen.getByTestId('template-cancel'));
  await waitFor(() => expect(screen.queryByTestId('template-preview-body')).toBeNull());
  expect(await mockRepos.scripts.list()).toHaveLength(0);
  expect(events.filter((e) => e.name === 'script_created')).toHaveLength(0);
  expect(mockReplace).not.toHaveBeenCalled();
});

it('marks the first-run "first script" step only on Use, not on opening the preview or Cancel', async () => {
  const { useFirstRun } = require('../../state/firstRun');
  useFirstRun.getState().reset();
  const steps = () => events.filter((e) => e.name === 'first_run_step');
  const Templates = require('../templates').default;
  await renderScreen(<Templates />);

  fireEvent.press(screen.getByTestId('template-quickTip'));
  expect(await screen.findByTestId('template-preview-body')).toBeTruthy();
  expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
  fireEvent.press(screen.getByTestId('template-cancel'));
  await waitFor(() => expect(screen.queryByTestId('template-preview-body')).toBeNull());
  expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
  expect(steps()).toHaveLength(0);

  fireEvent.press(screen.getByTestId('template-howTo'));
  expect(await screen.findByTestId('template-preview-body')).toBeTruthy();
  expect(useFirstRun.getState().flags.firstScriptCreated).toBe(false);
  fireEvent.press(screen.getByRole('button', { name: 'Use template' }));
  await waitFor(() => expect(useFirstRun.getState().flags.firstScriptCreated).toBe(true));
  expect(steps()).toEqual([expect.objectContaining({ step: 'script_created' })]);
});
