'use client';

import { Radar, Volume2, VolumeX } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { useNow } from '@/hooks/useNow';
import { unlockAudio, sonarPing } from '@/lib/audio';
import { cn } from '@/lib/utils';

export function Header() {
  const { muted, setMuted, events, news, markets, correlation } = useIntel();
  const now = useNow(1000);

  const health = [
    { k: 'MKT', ok: !markets.error && !!markets.data },
    { k: 'GEO', ok: !events.error && !!events.data },
    { k: 'WIRE', ok: !news.error && !!news.data },
    { k: 'CORR', ok: !correlation.error && !!correlation.data },
  ];

  return (
    <header className="flex items-center justify-between gap-4 border-b border-edge bg-obsidian px-4 py-2">
      <div className="flex items-center gap-3">
        <div className="relative flex h-8 w-8 items-center justify-center rounded border border-cyan/40 bg-cyan/5">
          <Radar className="h-4 w-4 text-cyan" />
          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 animate-blink rounded-full bg-threat" />
        </div>
        <div>
          <h1 className="font-mono text-sm font-bold tracking-[0.22em] text-slate-100">GLOBAL INTEL MONITOR</h1>
          <p className="font-mono text-[10px] tracking-[0.18em] text-muted">CYBER · MARITIME · MACRO PATTERN OPS</p>
        </div>
      </div>

      <div className="hidden items-center gap-3 md:flex">
        {health.map((h) => (
          <span key={h.k} className="flex items-center gap-1 font-mono text-[10px] tracking-wider text-slate-400">
            <span className={cn('h-1.5 w-1.5 rounded-full', h.ok ? 'bg-up' : 'bg-threat animate-blink')} />
            {h.k}
          </span>
        ))}
      </div>

      <div className="flex items-center gap-4">
        <div className="text-right font-mono leading-tight" suppressHydrationWarning>
          <div className="text-xs font-semibold text-cyan">{now ? new Date(now).toISOString().slice(11, 19) + ' UTC' : '--:--:-- UTC'}</div>
          <div className="text-[10px] text-muted">{now ? new Date(now).toLocaleTimeString([], { hour12: false }) + ' LOCAL' : '--:--:-- LOCAL'}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            unlockAudio();
            const next = !muted;
            setMuted(next);
            if (!next) setTimeout(() => sonarPing(0.08), 50);
          }}
          className={cn(
            'flex items-center gap-1.5 rounded-sm border px-2 py-1.5 font-mono text-[10px] font-semibold tracking-wider',
            muted ? 'border-edge text-muted hover:text-slate-200' : 'border-cyan/50 bg-cyan/10 text-cyan',
          )}
          title="Sonar ping on new high-severity events"
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          {muted ? 'MUTED' : 'SONAR ON'}
        </button>
      </div>
    </header>
  );
}
