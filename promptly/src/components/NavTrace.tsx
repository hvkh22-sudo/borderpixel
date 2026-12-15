/**
 * Writes the B62 navigation trace (see services/navTrace.ts): app state changes, incoming links (first
 * path segment only) and every change of the root stack's route list. Renders nothing.
 */
import { useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';

import { describeRoutes, linkSegment, navTrace } from '../services/navTrace';

export function NavTrace() {
  const state = useRootNavigationState();
  const routes = describeRoutes(state);

  useEffect(() => {
    navTrace(`appstate ${AppState.currentState}`);
    const app = AppState.addEventListener('change', (s) => navTrace(`appstate ${s}`));
    const link = Linking.addEventListener('url', (e) => navTrace(`url ${linkSegment(e.url)}`));
    return () => {
      app.remove();
      link.remove();
    };
  }, []);

  useEffect(() => {
    navTrace(`state ${routes}`);
  }, [routes]);

  return null;
}
