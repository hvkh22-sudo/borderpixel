import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Loads data whenever the screen gains focus or `deps` change; keeps the last
 * value while reloading. `deps` must be JSON-serializable.
 *
 * A `deps` change (or `reload`) while the screen is covered by another one loads only once the
 * screen is focused again, and the frames before that load lands show the old data. `refresh`
 * loads right away, focused or not, for a screen that must be current the moment it is uncovered.
 */
export function useFocusData<T>(
  load: () => Promise<T>,
  deps: unknown[] = [],
): { data: T | undefined; reload: () => void; refresh: () => void; error: unknown } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>(null);
  const [version, setVersion] = useState(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  // Only the latest load applies its result: a blur (or a newer load) drops one still running.
  const latest = useRef(0);
  const start = useCallback(() => {
    const id = ++latest.current;
    loadRef
      .current()
      .then((v) => id === latest.current && (setData(v), setError(null)))
      .catch((e) => id === latest.current && setError(e));
    return id;
  }, []);
  const key = JSON.stringify(deps);
  const run = useCallback(() => {
    const id = start();
    return () => {
      if (latest.current === id) latest.current++;
    };
    // `key` and `version` intentionally trigger reloads.
  }, [key, version]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(run);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const refresh = useCallback(() => {
    start();
  }, [start]);
  return { data, reload, refresh, error };
}
