/**
 * Memoizes `compute` by its exact string argument in a small LRU cache: a hit moves the entry to the
 * newest end, and past `max` entries the least recently used one is dropped, so memory stays bounded
 * however many distinct strings pass through. In memory only; nothing is persisted.
 */
export function boundedMemo<V>(max: number, compute: (key: string) => V): (key: string) => V {
  const cache = new Map<string, V>();
  return (key) => {
    if (cache.has(key)) {
      const hit = cache.get(key) as V;
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const value = compute(key);
    cache.set(key, value);
    if (cache.size > max) cache.delete(cache.keys().next().value as string);
    return value;
  };
}
