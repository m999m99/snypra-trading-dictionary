import Parser from 'rss-parser';
import { cached, UA } from './cache';
import { classifyNews, extractKeywords, stableId, stripHtml } from './classify';
import type { NewsItem, NewsResponse, SourceStatus, TrendingCluster } from './types';

export const NEWS_POLL_MS = 60_000;
const FEED_TTL = 55_000;
const TREND_WINDOW_MS = 60 * 60_000;
const TREND_MIN = 3;

export const AU_CYBER_FEED = 'Google News AU Cyber';
const AU_CYBER_MAX = 30;

export const FEEDS = [
  { name: 'BBC World', url: 'http://feeds.bbci.co.uk/news/world/rss.xml' },
  { name: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml' },
  { name: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { name: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
  { name: 'OilPrice.com', url: 'https://oilprice.com/rss/main' },
  // None of the feeds above is Australian, so Australian cyber incidents only showed
  // up when a global outlet happened to cover one. This search feed adds them.
  {
    name: AU_CYBER_FEED,
    url:
      'https://news.google.com/rss/search?q=' +
      encodeURIComponent('(cyberattack OR "cyber attack" OR "cyber incident" OR "data breach" OR ransomware OR hackers OR hacked) Australia when:2d') +
      '&hl=en-AU&gl=AU&ceid=AU:en',
  },
];

const parser = new Parser({
  timeout: 10_000,
  headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' },
});

type RawItem = Omit<NewsItem, 'trending'>;

async function loadFeed(name: string, url: string): Promise<RawItem[]> {
  const feed = await parser.parseURL(url);
  const items: RawItem[] = [];
  for (const it of feed.items ?? []) {
    let title = stripHtml(it.title ?? '').trim();
    // Google News appends " - Publisher" to titles; drop it so a masthead such as
    // "The Washington Post" isn't geocoded as the story's location.
    if (name.startsWith('Google News')) title = title.replace(/\s+-\s+[^-]+$/, '').trim();
    const link = (it.link ?? it.guid ?? '').trim();
    if (!title || !link) continue;
    const dateStr = it.isoDate ?? it.pubDate;
    const d = dateStr ? new Date(dateStr) : null;
    const publishedAt = d && !isNaN(d.getTime()) ? d.toISOString() : new Date().toISOString();
    // Google News summaries are only the title and publisher again, so skip them.
    const summary = name.startsWith('Google News') ? '' : stripHtml(it.contentSnippet ?? it.summary ?? it.content ?? '').slice(0, 320);
    items.push({
      id: stableId(name, link),
      title,
      link,
      source: name,
      publishedAt,
      summary,
      category: classifyNews(`${title} ${summary}`),
      keywords: extractKeywords(title),
    });
  }
  return items;
}

function normTitle(t: string) {
  return t.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').slice(0, 70);
}

export function computeTrending(items: Pick<NewsItem, 'id' | 'keywords' | 'publishedAt'>[], now = Date.now()): TrendingCluster[] {
  const map = new Map<string, Set<string>>();
  for (const it of items) {
    if (now - new Date(it.publishedAt).getTime() > TREND_WINDOW_MS) continue;
    for (const k of it.keywords) {
      if (!map.has(k)) map.set(k, new Set());
      map.get(k)!.add(it.id);
    }
  }
  const clusters = [...map.entries()]
    .filter(([, ids]) => ids.size >= TREND_MIN)
    .map(([keyword, ids]) => ({ keyword, count: ids.size, itemIds: [...ids] }))
    .sort((a, b) => b.count - a.count);
  // Drop clusters that are strict subsets of a bigger one (e.g. "iran" vs "iranian" on identical headlines).
  const kept: TrendingCluster[] = [];
  for (const c of clusters) {
    const dup = kept.some((k) => k.count >= c.count && c.itemIds.every((id) => k.itemIds.includes(id)));
    if (!dup) kept.push(c);
  }
  return kept.slice(0, 12);
}

export async function getNews(): Promise<NewsResponse> {
  const results = await Promise.all(
    FEEDS.map(async (f) => ({ f, res: await cached(`news:${f.url}`, FEED_TTL, () => loadFeed(f.name, f.url), 45_000) })),
  );

  const sources: SourceStatus[] = results.map(({ f, res }) => ({
    name: f.name,
    status: res.status,
    count: res.data?.length ?? 0,
    updatedAt: res.fetchedAt ? new Date(res.fetchedAt).toISOString() : null,
    error: res.error,
  }));

  const seenLink = new Set<string>();
  const seenTitle = new Set<string>();
  const merged: RawItem[] = [];
  for (const { f, res } of results) {
    // The AU cyber search returns up to 100 items; cap it so it can't crowd global stories off the wire.
    const items = f.name === AU_CYBER_FEED ? (res.data ?? []).slice().sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, AU_CYBER_MAX) : res.data ?? [];
    for (const it of items) {
      const nt = normTitle(it.title);
      if (seenLink.has(it.link) || seenTitle.has(nt)) continue;
      seenLink.add(it.link);
      seenTitle.add(nt);
      merged.push(it);
    }
  }
  merged.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const top = merged.slice(0, 250);

  const trending = computeTrending(top);
  const trendByItem = new Map<string, string[]>();
  for (const c of trending) for (const id of c.itemIds) trendByItem.set(id, [...(trendByItem.get(id) ?? []), c.keyword]);

  return {
    items: top.map((it) => ({ ...it, trending: trendByItem.get(it.id) ?? [] })),
    trending,
    sources,
    fetchedAt: new Date().toISOString(),
  };
}
