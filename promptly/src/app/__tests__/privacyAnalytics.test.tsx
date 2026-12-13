/**
 * @jest-environment node
 */
/*
 * Settings › Privacy: the "Share anonymous usage statistics" toggle exists only when an analytics
 * provider is configured (B7). With none (the launch build), it would do nothing while the App
 * Privacy answers say no usage data is collected.
 */
import { fireEvent, screen } from '@testing-library/react-native';

import { useSettings } from '../../state/settings';
import { renderScreen } from './testUtils';

jest.mock('../../services/purchases', () => ({ purchasesAvailable: () => false, appUserId: async () => null }));
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));

const ENV = ['EXPO_PUBLIC_ANALYTICS_PROVIDER', 'EXPO_PUBLIC_ANALYTICS_URL'] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

const LABEL = 'Share anonymous usage statistics';

it('hides the analytics toggle when no provider is configured (launch build)', async () => {
  for (const k of ENV) delete process.env[k];
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await screen.findByText('Export my scripts');
  expect(screen.queryByLabelText(LABEL)).toBeNull();
  expect(screen.queryByText(LABEL)).toBeNull();
});

it('hides it for a provider without an https URL (no adapter resolves)', async () => {
  process.env.EXPO_PUBLIC_ANALYTICS_PROVIDER = 'http-json';
  process.env.EXPO_PUBLIC_ANALYTICS_URL = 'http://insecure.example.com';
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  await screen.findByText('Export my scripts');
  expect(screen.queryByLabelText(LABEL)).toBeNull();
});

it('shows a working toggle when a provider is configured', async () => {
  process.env.EXPO_PUBLIC_ANALYTICS_PROVIDER = 'http-json';
  process.env.EXPO_PUBLIC_ANALYTICS_URL = 'https://events.example.com/v1';
  useSettings.getState().set({ analyticsEnabled: false });
  const Privacy = require('../settings/privacy').default;
  await renderScreen(<Privacy />);
  const toggle = await screen.findByLabelText(LABEL);
  await fireEvent(toggle, 'valueChange', true);
  expect(useSettings.getState().analyticsEnabled).toBe(true);
});
