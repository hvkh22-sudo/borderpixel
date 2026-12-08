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

it('lists every template and creates a script from the chosen one', async () => {
  const Templates = require('../templates').default;
  await renderScreen(<Templates />);
  for (const tpl of templatesFor('en')) expect(screen.getByTestId(`template-${tpl.id}`)).toBeTruthy();
  expect(screen.getByLabelText('Quick tip, ~30s')).toBeTruthy();

  fireEvent.press(screen.getByTestId('template-howTo'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/scripts\//)));
  const [script] = await mockRepos.scripts.list();
  expect(script).toMatchObject({ title: 'How-to in steps', body: templatesFor('en').find((t) => t.id === 'howTo')!.body });
  expect(events).toContainEqual(expect.objectContaining({ name: 'script_created', source: 'template' }));
  expect(JSON.stringify(events)).not.toMatch(/How-to|steps/);
});
