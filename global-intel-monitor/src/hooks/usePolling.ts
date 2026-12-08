'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface PollState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  lastSuccess: number | null;
  nextAt: number | null;
  refresh: () => void;
}

/** Fetch `url` now and every `intervalMs`; keeps last good data on failure. Pauses while tab is hidden. */
export function usePolling<T>(url: string, intervalMs: number): PollState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastSuccess, setLastSuccess] = useState<number | null>(null);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef(false);

  const run = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    if (!inflight.current) {
      inflight.current = true;
      setLoading(true);
      try {
        const res = await fetch(url, { cache: 'no-store' });
        const json = await res.json();
        if (!res.ok) throw new Error((json && json.error) || `HTTP ${res.status}`);
        setData(json as T);
        setError(null);
        setLastSuccess(Date.now());
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Request failed');
      } finally {
        inflight.current = false;
        setLoading(false);
      }
    }
    setNextAt(Date.now() + intervalMs);
    timer.current = setTimeout(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        // Defer until visible to save upstream quota.
        const onVis = () => {
          if (!document.hidden) {
            document.removeEventListener('visibilitychange', onVis);
            void run();
          }
        };
        document.addEventListener('visibilitychange', onVis);
      } else {
        void run();
      }
    }, intervalMs);
  }, [url, intervalMs]);

  useEffect(() => {
    void run();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [run]);

  return { data, error, loading, lastSuccess, nextAt, refresh: () => void run() };
}
