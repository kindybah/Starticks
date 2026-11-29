import { useCallback, useEffect, useRef, useState } from 'react';

/** Minimal loader with pull-to-refresh support: { data, error, loading, refreshing, reload, refresh }. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<Error | undefined>();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const run = useCallback(async (mode: 'load' | 'refresh') => {
    if (mode === 'load') setLoading(true);
    else setRefreshing(true);
    setError(undefined);
    try {
      setData(await fnRef.current());
    } catch (e) {
      setError(e as Error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    run('load');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, setData, error, loading, refreshing, reload: () => run('load'), refresh: () => run('refresh') };
}
