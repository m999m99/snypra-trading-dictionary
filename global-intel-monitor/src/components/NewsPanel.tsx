'use client';

import { useMemo, useState } from 'react';
import { Bookmark, BookmarkCheck, Flame, RefreshCw, Search } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { Panel, StatusPill } from './ui';
import { useNow } from '@/hooks/useNow';
import { cn, timeAgo } from '@/lib/utils';
import type { NewsCategory, NewsItem } from '@/lib/types';

type Tab = 'ALL' | NewsCategory | 'PINNED';
const TABS: { k: Tab; label: string }[] = [
  { k: 'ALL', label: 'ALL' },
  { k: 'HORMUZ_OIL', label: 'HORMUZ/OIL' },
  { k: 'CYBER_AI', label: 'CYBER/AI' },
  { k: 'MACRO', label: 'MACRO' },
  { k: 'PINNED', label: 'PINNED' },
];

const CAT_COLOR: Record<NewsCategory, string> = {
  HORMUZ_OIL: 'text-warn border-warn/40',
  CYBER_AI: 'text-cyan border-cyan/40',
  MACRO: 'text-up border-up/40',
  GENERAL: 'text-slate-400 border-edge',
};

export function NewsPanel() {
  const { news, pinnedNews, togglePinNews } = useIntel();
  const now = useNow(15_000);
  const [tab, setTab] = useState<Tab>('ALL');
  const [q, setQ] = useState('');

  const pinnedIds = useMemo(() => new Set(pinnedNews.map((p) => p.id)), [pinnedNews]);

  const items = useMemo(() => {
    let list: NewsItem[] = tab === 'PINNED' ? pinnedNews : news.data?.items ?? [];
    if (tab !== 'ALL' && tab !== 'PINNED') list = list.filter((n) => n.category === tab);
    const term = q.trim().toLowerCase();
    if (term) list = list.filter((n) => `${n.title} ${n.summary} ${n.source}`.toLowerCase().includes(term));
    return list.slice(0, 150);
  }, [news.data, pinnedNews, tab, q]);

  const secs = news.nextAt && now ? Math.max(0, Math.ceil((news.nextAt - now) / 1000)) : null;
  const trending = news.data?.trending ?? [];

  return (
    <Panel
      title="Intel Wire"
      className="h-full"
      bodyClassName="flex flex-col"
      right={
        <div className="flex items-center gap-2 font-mono text-[10px] text-muted">
          <span suppressHydrationWarning>{secs != null ? `${secs}s` : '--'}</span>
          <button type="button" onClick={news.refresh} className="hover:text-cyan" aria-label="Refresh news">
            <RefreshCw className={cn('h-3 w-3', news.loading && 'animate-spin')} />
          </button>
        </div>
      }
    >
      <div className="space-y-2 border-b border-edge p-2">
        <div className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => setTab(t.k)}
              className={cn(
                'whitespace-nowrap rounded-sm border px-2 py-1 font-mono text-[10px] font-semibold tracking-wider',
                tab === t.k ? 'border-cyan/60 bg-cyan/10 text-cyan' : 'border-edge text-slate-400 hover:text-slate-200',
              )}
            >
              {t.label}
              {t.k === 'PINNED' && pinnedNews.length ? ` (${pinnedNews.length})` : ''}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 rounded-sm border border-edge bg-obsidian px-2 py-1.5 focus-within:border-cyan/50">
          <Search className="h-3 w-3 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter headlines…"
            className="w-full bg-transparent font-mono text-[11px] text-slate-200 placeholder:text-muted focus:outline-none"
          />
        </label>
        {trending.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {trending.slice(0, 6).map((t) => (
              <button
                key={t.keyword}
                type="button"
                onClick={() => setQ(t.keyword)}
                className="inline-flex items-center gap-1 rounded-sm border border-threat/50 bg-threat/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-threat hover:bg-threat/20"
                title={`${t.count} headlines in the last 60 min`}
              >
                <Flame className="h-2.5 w-2.5" /> {t.keyword.toUpperCase()} ×{t.count}
              </button>
            ))}
          </div>
        )}
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-edge overflow-y-auto">
        {!news.data && !news.error && Array.from({ length: 8 }, (_, i) => <li key={i} className="m-2 h-14 animate-pulse rounded bg-panel2" />)}
        {news.error && !news.data && <li className="p-3 font-mono text-[11px] text-threat">Wire unavailable: {news.error}</li>}
        {news.data && items.length === 0 && <li className="p-3 font-mono text-[11px] text-muted">No headlines match.</li>}
        {items.map((n) => {
          const pinned = pinnedIds.has(n.id);
          return (
            <li key={n.id} className="group px-3 py-2 hover:bg-panel2/60">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="mb-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[9px]">
                    <span className="font-semibold text-slate-400">{n.source.toUpperCase()}</span>
                    <span className="text-muted" suppressHydrationWarning>
                      {now ? timeAgo(n.publishedAt, now) : ''}
                    </span>
                    <span className={cn('rounded-sm border px-1', CAT_COLOR[n.category])}>{n.category.replace('_', '/')}</span>
                    {n.trending.length > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-sm border border-threat/50 bg-threat/10 px-1 font-bold text-threat" title={`Cluster: ${n.trending.join(', ')}`}>
                        🔥 TRENDING CLUSTER
                      </span>
                    )}
                  </div>
                  <a href={n.link} target="_blank" rel="noopener noreferrer" className="block text-[12.5px] leading-snug text-slate-100 hover:text-cyan">
                    {n.title}
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => togglePinNews(n)}
                  className={cn('mt-0.5 rounded p-1', pinned ? 'text-warn' : 'text-muted opacity-60 hover:text-cyan group-hover:opacity-100')}
                  aria-label={pinned ? 'Unpin headline' : 'Pin headline'}
                >
                  {pinned ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <footer className="flex flex-wrap gap-x-2 gap-y-1 border-t border-edge px-2 py-1.5">
        {(news.data?.sources ?? []).map((s) => (
          <span key={s.name} className="flex items-center gap-1 font-mono text-[9px] text-slate-400" title={s.error ?? `${s.count} items`}>
            {s.name} <StatusPill status={s.status} />
          </span>
        ))}
      </footer>
    </Panel>
  );
}
