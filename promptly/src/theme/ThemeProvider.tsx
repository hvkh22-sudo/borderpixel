import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { Appearance, useColorScheme } from 'react-native';

import { useSettings } from '../state/settings';
import { ColorTokens, darkColors, lightColors } from './tokens';

export interface Theme {
  dark: boolean;
  colors: ColorTokens;
}

const ThemeContext = createContext<Theme>({ dark: true, colors: darkColors });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const pref = useSettings((s) => s.appearance);
  const [, resync] = useReducer((n: number) => n + 1, 0);
  // Native UI (keyboard, Alert.alert, Android dialogs, native sheets) follows the app's choice, not the
  // phone's mode. Runs at mount, at hydrate and on every change of the setting. 'auto' lifts the override.
  useEffect(() => {
    Appearance.setColorScheme(pref === 'system' ? 'auto' : pref);
    // setColorScheme refreshes the cached scheme without emitting a change: re-render so useColorScheme
    // reads the real phone mode again instead of the override that was just lifted.
    if (pref === 'system') resync();
  }, [pref]);
  const dark = pref === 'system' ? system !== 'light' : pref === 'dark';
  const value = useMemo(() => ({ dark, colors: dark ? darkColors : lightColors }), [dark]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
