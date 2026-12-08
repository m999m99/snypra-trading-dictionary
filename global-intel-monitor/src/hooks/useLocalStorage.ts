'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * SSR-safe localStorage state. Always renders `initial` on the server and first client paint
 * (no hydration mismatch), then loads the stored value after mount.
 */
export function useLocalStorage<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const keyRef = useRef(key);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw != null) setValue(JSON.parse(raw) as T);
    } catch {
      /* corrupt or unavailable storage: keep initial */
    }
    setLoaded(true);
    keyRef.current = key;
  }, [key]);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(keyRef.current, JSON.stringify(value));
    } catch {
      /* quota exceeded / private mode */
    }
  }, [value, loaded]);

  const set = useCallback((v: T | ((prev: T) => T)) => setValue(v), []);
  return [value, set, loaded] as const;
}
