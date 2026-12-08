/**
 * One-shot collector for the static GitHub Pages monitor.
 * Fetches every live source with the same code the Next.js API routes use and
 * writes one JSON snapshot. Usage: tsx scripts/collect.ts <out.json> [previous.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { getMarkets } from '../src/lib/markets';
import { getEvents } from '../src/lib/events';
import { seedGdelt } from '../src/lib/gdelt';
import { getNews } from '../src/lib/news';
import { getCalendar, seedCalendar } from '../src/lib/calendar';
import { computeCorrelation } from '../src/lib/correlation';
import type { CalendarResponse, EventsResponse } from '../src/lib/types';

async function main() {
  const [out, prevPath] = process.argv.slice(2);
  if (!out) throw new Error('usage: collect.ts <out.json> [previous.json]');

  if (prevPath) {
    try {
      const prev = JSON.parse(readFileSync(prevPath, 'utf8')) as { events?: EventsResponse; calendar?: CalendarResponse };
      seedGdelt(prev.events?.events ?? []);
      seedCalendar(prev.calendar?.events);
    } catch {
      console.warn('No usable previous snapshot; GDELT history starts from the latest files.');
    }
  }

  const [markets, events, news, calendar] = await Promise.all([getMarkets(), getEvents(), getNews(), getCalendar()]);
  const correlation = computeCorrelation(markets, events, news);
  const snapshot = { generatedAt: new Date().toISOString(), markets, events, news, correlation, calendar };
  writeFileSync(out, JSON.stringify(snapshot));

  const line = (n: string, s: { status: string; count?: number; error?: string }) => `${n}: ${s.status}${s.count != null ? ` (${s.count})` : ''}${s.error ? ` — ${s.error}` : ''}`;
  for (const q of markets.quotes) console.log(line(`market ${q.key}`, { status: q.status, error: q.price == null ? 'no price' : undefined }));
  for (const s of events.sources) console.log(line(`events ${s.name}`, s));
  for (const s of news.sources) console.log(line(`news ${s.name}`, s));
  console.log(line(`calendar ${calendar.source.name}`, calendar.source));
  console.log(`score ${correlation.score} ${correlation.level}; ${events.events.length} events, ${news.items.length} headlines`);
}

// Exit explicitly: keep-alive sockets from the feed fetches otherwise hold the
// process open until the CI job times out, and the snapshot never gets published.
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
