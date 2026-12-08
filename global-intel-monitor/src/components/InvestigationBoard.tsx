'use client';

import { Crosshair, Download, ExternalLink, X } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { CATEGORY_META, downloadJson, fmtUtc } from '@/lib/utils';

export function InvestigationBoard() {
  const { pinnedEvents, togglePinEvent, pinnedNews, togglePinNews, notes, setNotes, rules, correlation, markets, setSelectedEvent } = useIntel();

  const exportJson = () => {
    downloadJson(`investigation-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`, {
      exportedAt: new Date().toISOString(),
      hypothesis: notes,
      pinnedEvents,
      pinnedNews,
      customRules: rules,
      snapshot: {
        escalationScore: correlation.data?.score ?? null,
        level: correlation.data?.level ?? null,
        activeSignals: correlation.data?.signals.filter((s) => s.active).map((s) => s.name) ?? [],
        quotes: markets.data?.quotes.map((q) => ({ key: q.key, price: q.price, changePct: q.changePct, status: q.status, updatedAt: q.updatedAt })) ?? [],
      },
    });
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-3">
      <section className="flex min-h-0 flex-col rounded border border-edge bg-obsidian">
        <h3 className="border-b border-edge px-3 py-1.5 font-mono text-[10px] font-bold tracking-[0.16em] text-cyan">PINNED MAP EVENTS ({pinnedEvents.length})</h3>
        <ul className="min-h-[120px] flex-1 divide-y divide-edge overflow-y-auto">
          {pinnedEvents.length === 0 && <li className="p-3 font-mono text-[10px] text-muted">Click a map pin → “Pin to Investigation Board”.</li>}
          {pinnedEvents.map((e) => (
            <li key={e.id} className="flex items-start gap-2 px-3 py-2">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: CATEGORY_META[e.category].color }} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11.5px] text-slate-100" title={e.title}>
                  {e.title}
                </p>
                <p className="font-mono text-[9px] text-muted">
                  SEV {e.severity} · {e.source} · {fmtUtc(e.timestamp)}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedEvent(e)} className="p-0.5 text-muted hover:text-cyan" aria-label="Inspect">
                <Crosshair className="h-3 w-3" />
              </button>
              <button type="button" onClick={() => togglePinEvent(e)} className="p-0.5 text-muted hover:text-threat" aria-label="Unpin">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex min-h-0 flex-col rounded border border-edge bg-obsidian">
        <h3 className="border-b border-edge px-3 py-1.5 font-mono text-[10px] font-bold tracking-[0.16em] text-cyan">PINNED HEADLINES ({pinnedNews.length})</h3>
        <ul className="min-h-[120px] flex-1 divide-y divide-edge overflow-y-auto">
          {pinnedNews.length === 0 && <li className="p-3 font-mono text-[10px] text-muted">Use the bookmark icon on any Intel Wire headline.</li>}
          {pinnedNews.map((n) => (
            <li key={n.id} className="flex items-start gap-2 px-3 py-2">
              <div className="min-w-0 flex-1">
                <a href={n.link} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-[11.5px] text-slate-100 hover:text-cyan">
                  {n.title}
                </a>
                <p className="font-mono text-[9px] text-muted">
                  {n.source} · {fmtUtc(n.publishedAt)}
                </p>
              </div>
              <a href={n.link} target="_blank" rel="noopener noreferrer" className="p-0.5 text-muted hover:text-cyan" aria-label="Open">
                <ExternalLink className="h-3 w-3" />
              </a>
              <button type="button" onClick={() => togglePinNews(n)} className="p-0.5 text-muted hover:text-threat" aria-label="Unpin">
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex min-h-0 flex-col rounded border border-edge bg-obsidian">
        <div className="flex items-center justify-between border-b border-edge px-3 py-1.5">
          <h3 className="font-mono text-[10px] font-bold tracking-[0.16em] text-cyan">HYPOTHESIS SCRATCHPAD</h3>
          <button type="button" onClick={exportJson} className="flex items-center gap-1 rounded-sm border border-cyan/50 px-1.5 py-0.5 font-mono text-[9px] font-bold text-cyan hover:bg-cyan/10">
            <Download className="h-3 w-3" /> EXPORT JSON
          </button>
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={'Working hypothesis…\n\ne.g. Tanker seizures near Hormuz + WTI > +2% → expect Brent/WTI spread widening; invalidate if crude gives back gains by NY close.'}
          className="min-h-[140px] flex-1 resize-none bg-transparent p-3 font-mono text-[11px] leading-relaxed text-slate-200 placeholder:text-muted focus:outline-none"
          spellCheck={false}
        />
        <p className="border-t border-edge px-3 py-1 font-mono text-[9px] text-muted">Autosaved to this browser · {notes.length} chars</p>
      </section>
    </div>
  );
}
