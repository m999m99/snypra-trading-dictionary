'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePolling, type PollState } from '@/hooks/usePolling';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { sonarPing, unlockAudio } from '@/lib/audio';
import type { CorrelationResponse, CustomRule, EventsResponse, IntelEvent, MarketsResponse, NewsItem, NewsResponse } from '@/lib/types';

export const POLL = { markets: 45_000, news: 60_000, events: 90_000, correlation: 60_000 };
const PING_SEVERITY = 7;

interface IntelCtx {
  markets: PollState<MarketsResponse>;
  news: PollState<NewsResponse>;
  events: PollState<EventsResponse>;
  correlation: PollState<CorrelationResponse>;
  newEventIds: Set<string>;

  pinnedEvents: IntelEvent[];
  togglePinEvent: (e: IntelEvent) => void;
  pinnedNews: NewsItem[];
  togglePinNews: (n: NewsItem) => void;
  notes: string;
  setNotes: (s: string) => void;
  rules: CustomRule[];
  setRules: (r: CustomRule[] | ((p: CustomRule[]) => CustomRule[])) => void;

  muted: boolean;
  setMuted: (m: boolean) => void;
  selectedEvent: IntelEvent | null;
  setSelectedEvent: (e: IntelEvent | null) => void;
}

const Ctx = createContext<IntelCtx | null>(null);

export function useIntel() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useIntel must be used inside <IntelProvider>');
  return c;
}

export function IntelProvider({ children }: { children: ReactNode }) {
  const markets = usePolling<MarketsResponse>('/api/markets', POLL.markets);
  const news = usePolling<NewsResponse>('/api/news', POLL.news);
  const events = usePolling<EventsResponse>('/api/events', POLL.events);
  const correlation = usePolling<CorrelationResponse>('/api/correlation', POLL.correlation);

  const [pinnedEvents, setPinnedEvents] = useLocalStorage<IntelEvent[]>('gim.pinnedEvents', []);
  const [pinnedNews, setPinnedNews] = useLocalStorage<NewsItem[]>('gim.pinnedNews', []);
  const [notes, setNotes] = useLocalStorage<string>('gim.notes', '');
  const [rules, setRules] = useLocalStorage<CustomRule[]>('gim.rules', []);
  const [muted, setMuted] = useLocalStorage<boolean>('gim.muted', false);
  const [selectedEvent, setSelectedEvent] = useState<IntelEvent | null>(null);

  /* ---- New-event detection for radar rings + sonar ---- */
  const knownIds = useRef<Set<string> | null>(null);
  const [newEventIds, setNewEventIds] = useState<Set<string>>(new Set());
  const clearTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    const list = events.data?.events;
    if (!list) return;
    const ids = new Set(list.map((e) => e.id));
    if (knownIds.current === null) {
      // First load: everything is baseline; nothing pings.
      knownIds.current = ids;
      return;
    }
    const fresh = list.filter((e) => !knownIds.current!.has(e.id));
    knownIds.current = new Set([...knownIds.current, ...ids]);
    if (!fresh.length) return;
    setNewEventIds(new Set(fresh.map((e) => e.id)));
    if (!mutedRef.current && fresh.some((e) => e.severity >= PING_SEVERITY)) sonarPing();
    if (clearTimer.current) clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setNewEventIds(new Set()), 60_000);
  }, [events.data]);

  useEffect(() => () => {
    if (clearTimer.current) clearTimeout(clearTimer.current);
  }, []);

  // Browsers require a gesture before audio; unlock on first interaction.
  useEffect(() => {
    const h = () => unlockAudio();
    window.addEventListener('pointerdown', h, { once: true });
    window.addEventListener('keydown', h, { once: true });
    return () => {
      window.removeEventListener('pointerdown', h);
      window.removeEventListener('keydown', h);
    };
  }, []);

  const togglePinEvent = useCallback(
    (e: IntelEvent) => setPinnedEvents((p) => (p.some((x) => x.id === e.id) ? p.filter((x) => x.id !== e.id) : [e, ...p])),
    [setPinnedEvents],
  );
  const togglePinNews = useCallback(
    (n: NewsItem) => setPinnedNews((p) => (p.some((x) => x.id === n.id) ? p.filter((x) => x.id !== n.id) : [n, ...p])),
    [setPinnedNews],
  );

  const value = useMemo<IntelCtx>(
    () => ({
      markets,
      news,
      events,
      correlation,
      newEventIds,
      pinnedEvents,
      togglePinEvent,
      pinnedNews,
      togglePinNews,
      notes,
      setNotes,
      rules,
      setRules,
      muted,
      setMuted,
      selectedEvent,
      setSelectedEvent,
    }),
    [markets, news, events, correlation, newEventIds, pinnedEvents, togglePinEvent, pinnedNews, togglePinNews, notes, setNotes, rules, setRules, muted, setMuted, selectedEvent],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
