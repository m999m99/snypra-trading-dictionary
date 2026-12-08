'use client';

import { ExternalLink, MapPin, Pin, PinOff, X } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { SeverityGauge } from './ui';
import { CATEGORY_META, cn, fmtUtc } from '@/lib/utils';

export function InspectorDrawer() {
  const { selectedEvent: e, setSelectedEvent, pinnedEvents, togglePinEvent } = useIntel();
  const open = !!e;
  const pinned = !!e && pinnedEvents.some((p) => p.id === e.id);

  return (
    <aside
      className={cn(
        'absolute right-0 top-0 z-20 flex h-full w-[340px] max-w-full flex-col border-l border-cyan/30 bg-obsidian/95 shadow-[0_0_40px_rgba(0,240,255,0.08)] backdrop-blur transition-transform duration-300',
        open ? 'translate-x-0' : 'pointer-events-none translate-x-full',
      )}
      aria-hidden={!open}
    >
      {e && (
        <>
          <header className="flex items-start justify-between gap-2 border-b border-edge px-4 py-3">
            <div>
              <div className="font-mono text-[10px] tracking-[0.2em] text-cyan">INTEL INSPECTOR</div>
              <span
                className="mt-1 inline-block rounded-sm border px-1.5 py-px font-mono text-[10px] font-bold"
                style={{ color: CATEGORY_META[e.category].color, borderColor: CATEGORY_META[e.category].color }}
              >
                {CATEGORY_META[e.category].label}
              </span>
            </div>
            <button type="button" onClick={() => setSelectedEvent(null)} className="rounded p-1 text-muted hover:bg-panel2 hover:text-slate-100" aria-label="Close inspector">
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
            <h3 className="text-sm font-semibold leading-snug text-slate-100">{e.title}</h3>

            <div>
              <div className="mb-1 font-mono text-[9px] tracking-[0.18em] text-muted">SEVERITY</div>
              <SeverityGauge value={e.severity} />
            </div>

            <dl className="grid grid-cols-[88px_1fr] gap-x-2 gap-y-1.5 font-mono text-[11px]">
              <dt className="text-muted">COORDS</dt>
              <dd className="flex items-center gap-1 text-slate-200">
                <MapPin className="h-3 w-3 text-cyan" />
                {e.lat.toFixed(4)}, {e.lng.toFixed(4)}
              </dd>
              <dt className="text-muted">GEO PREC.</dt>
              <dd className={cn(e.geoPrecision === 'approx' || e.geoPrecision === 'country' ? 'text-warn' : 'text-slate-200')}>{e.geoPrecision.toUpperCase()}</dd>
              <dt className="text-muted">UTC</dt>
              <dd className="text-slate-200">{fmtUtc(e.timestamp)}</dd>
              <dt className="text-muted">LOCAL</dt>
              <dd className="text-slate-200" suppressHydrationWarning>
                {new Date(e.timestamp).toLocaleString([], { hour12: false })}
              </dd>
              <dt className="text-muted">SOURCE</dt>
              <dd className="text-slate-200">{e.source}</dd>
            </dl>

            <p className="text-xs leading-relaxed text-slate-300">{e.summary}</p>

            {e.url && (
              <a href={e.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-[11px] text-cyan hover:underline">
                <ExternalLink className="h-3 w-3" /> OPEN SOURCE
              </a>
            )}
          </div>
          <footer className="border-t border-edge p-3">
            <button
              type="button"
              onClick={() => togglePinEvent(e)}
              className={cn(
                'flex w-full items-center justify-center gap-2 rounded-sm border py-2 font-mono text-[11px] font-bold tracking-wider',
                pinned ? 'border-warn/60 bg-warn/10 text-warn' : 'border-cyan/60 bg-cyan/10 text-cyan hover:bg-cyan/20',
              )}
            >
              {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              {pinned ? 'UNPIN FROM INVESTIGATION BOARD' : 'PIN TO INVESTIGATION BOARD'}
            </button>
          </footer>
        </>
      )}
    </aside>
  );
}
