import { cached, fetchJson } from './cache';
import { stableId } from './classify';
import type { CalendarEvent, CalendarResponse } from './types';

/**
 * High-impact economic calendar (CPI, central-bank rate decisions, NFP, GDP...).
 * Source: the public weekly JSON feed behind Forex Factory's calendar. It carries
 * forecast and previous values but NOT actual results, and only covers the current
 * week (Sunday to Saturday, US Eastern time). Next week appears once the week rolls.
 */
const FEED_URL = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';
const SOURCE = 'Forex Factory calendar';

interface FeedRow {
  title?: string;
  country?: string;
  date?: string;
  impact?: string;
  forecast?: string;
  previous?: string;
}

// Last good list, carried between collector runs so a feed outage shows the
// week's schedule as CACHED instead of an empty panel.
const g = globalThis as unknown as { __gimCalendar?: CalendarEvent[] };

export function seedCalendar(prev: CalendarEvent[] | undefined) {
  if (Array.isArray(prev) && prev.length) g.__gimCalendar = prev;
}

export function parseCalendar(rows: FeedRow[]): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const r of rows) {
    if (r.impact !== 'High' || !r.title || !r.date) continue;
    const t = Date.parse(r.date);
    if (!Number.isFinite(t)) continue;
    const time = new Date(t).toISOString();
    const currency = (r.country ?? '').toUpperCase();
    out.push({
      id: `cal-${stableId(`${currency}|${r.title}|${time}`)}`,
      title: r.title.trim(),
      currency,
      time,
      forecast: (r.forecast ?? '').trim(),
      previous: (r.previous ?? '').trim(),
    });
  }
  return out.sort((a, b) => a.time.localeCompare(b.time) || a.currency.localeCompare(b.currency));
}

async function load(): Promise<CalendarEvent[]> {
  const rows = await fetchJson<FeedRow[]>(FEED_URL, {}, 15_000);
  if (!Array.isArray(rows)) throw new Error('calendar feed returned no list');
  return parseCalendar(rows);
}

export async function getCalendar(): Promise<CalendarResponse> {
  const r = await cached('cal:ff', 10 * 60_000, load, 2 * 60_000);
  let events = r.data;
  let status = r.status;
  if (events) g.__gimCalendar = events;
  else if (g.__gimCalendar?.length) {
    events = g.__gimCalendar;
    status = 'CACHED';
  }
  const list = events ?? [];
  return {
    events: list,
    source: {
      name: SOURCE,
      status,
      count: list.length,
      updatedAt: r.fetchedAt ? new Date(r.fetchedAt).toISOString() : null,
      error: r.error,
    },
    coverage: { from: list[0]?.time ?? null, to: list.at(-1)?.time ?? null },
    fetchedAt: new Date().toISOString(),
  };
}
