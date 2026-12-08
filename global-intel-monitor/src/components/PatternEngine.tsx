'use client';

import { CheckCircle2, CircleDashed, History, Info, Target } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { cn } from '@/lib/utils';
import type { CorrelationResponse } from '@/lib/types';

const LEVEL_COLOR: Record<CorrelationResponse['level'], string> = {
  LOW: '#10B981',
  GUARDED: '#00F0FF',
  ELEVATED: '#F59E0B',
  HIGH: '#FF7A45',
  SEVERE: '#FF3B5C',
};

function ScoreDial({ score, level }: { score: number; level: CorrelationResponse['level'] }) {
  const r = 52;
  const c = Math.PI * r; // half circle
  const color = LEVEL_COLOR[level];
  return (
    <svg viewBox="0 0 130 78" className="w-[180px]">
      <path d={`M 13 70 A ${r} ${r} 0 0 1 117 70`} fill="none" stroke="#1E293B" strokeWidth="10" strokeLinecap="round" />
      <path
        d={`M 13 70 A ${r} ${r} 0 0 1 117 70`}
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={`${(c * score) / 100} ${c}`}
        style={{ transition: 'stroke-dasharray .8s ease', filter: `drop-shadow(0 0 6px ${color}80)` }}
      />
      <text x="65" y="62" textAnchor="middle" className="font-mono" fontSize="26" fontWeight="700" fill="#F1F5F9">
        {score}
      </text>
      <text x="65" y="76" textAnchor="middle" className="font-mono" fontSize="8" letterSpacing="2" fill={color}>
        {level}
      </text>
    </svg>
  );
}

export function PatternEngine() {
  const { correlation } = useIntel();
  const d = correlation.data;

  if (!d) {
    return (
      <div className="p-4 font-mono text-[11px] text-muted">
        {correlation.error ? <span className="text-threat">Correlation engine unavailable: {correlation.error}</span> : 'Computing composite risk…'}
      </div>
    );
  }

  const sorted = [...d.signals].sort((a, b) => Number(b.active) - Number(a.active) || b.confidence - a.confidence);

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[280px_1fr]">
      <div className="space-y-3">
        <div className="flex flex-col items-center rounded border border-edge bg-obsidian p-3">
          <div className="font-mono text-[9px] tracking-[0.18em] text-muted">GLOBAL ESCALATION & ANOMALY SCORE</div>
          <ScoreDial score={d.score} level={d.level} />
        </div>
        <div className="space-y-2">
          {d.components.map((c) => (
            <div key={c.key} title={c.detail}>
              <div className="flex justify-between font-mono text-[10px]">
                <span className="text-slate-300">
                  {c.label} <span className="text-muted">×{c.weight}</span>
                </span>
                <span className="font-bold text-slate-100">{c.value}</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-edge">
                <div className="h-full rounded-full transition-all duration-700" style={{ width: `${c.value}%`, backgroundColor: c.value >= 70 ? '#FF3B5C' : c.value >= 40 ? '#F59E0B' : '#00F0FF' }} />
              </div>
              <div className="font-mono text-[9px] text-muted">{c.detail}</div>
            </div>
          ))}
        </div>
        <div className="font-mono text-[9px] text-muted">
          Feed coverage: markets {Math.round(d.dataQuality.markets * 100)}% · geo {Math.round(d.dataQuality.events * 100)}% · wire {Math.round(d.dataQuality.news * 100)}%
        </div>
      </div>

      <div className="grid min-h-0 grid-cols-1 gap-3 xl:grid-cols-3">
        {sorted.map((s) => (
          <article
            key={s.id}
            className={cn('flex flex-col rounded border bg-obsidian p-3', s.active ? 'border-threat/70 shadow-[0_0_24px_rgba(255,59,92,0.15)]' : 'border-edge')}
          >
            <header className="mb-2 flex items-start justify-between gap-2">
              <h3 className="font-mono text-[11px] font-bold tracking-wider text-slate-100">{s.name.toUpperCase()}</h3>
              <span
                className={cn(
                  'whitespace-nowrap rounded-sm border px-1.5 py-px font-mono text-[9px] font-bold',
                  s.active ? 'animate-blink border-threat bg-threat/15 text-threat' : s.confidence >= 0.5 ? 'border-warn/60 text-warn' : 'border-edge text-muted',
                )}
              >
                {s.active ? 'ACTIVE SIGNAL' : s.confidence >= 0.5 ? 'FORMING' : 'DORMANT'} · {Math.round(s.confidence * 100)}%
              </span>
            </header>
            <p className="mb-2 text-[11px] leading-relaxed text-slate-400">{s.description}</p>
            <ul className="mb-2 space-y-1">
              {s.factors.map((f) => (
                <li key={f.label} className="flex items-start gap-1.5 font-mono text-[10px]">
                  {f.met ? <CheckCircle2 className="mt-px h-3 w-3 shrink-0 text-up" /> : <CircleDashed className="mt-px h-3 w-3 shrink-0 text-muted" />}
                  <span className={f.met ? 'text-slate-200' : 'text-muted'}>
                    {f.label} <span className="text-cyan">[{f.detail}]</span>
                  </span>
                </li>
              ))}
            </ul>
            <details className="group mb-1">
              <summary className="flex cursor-pointer items-center gap-1 font-mono text-[10px] text-slate-400 hover:text-cyan">
                <History className="h-3 w-3" /> HISTORICAL PRECEDENT
              </summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10.5px] text-slate-400">
                {s.precedent.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </details>
            <details open={s.active} className="mt-auto">
              <summary className="flex cursor-pointer items-center gap-1 font-mono text-[10px] text-slate-400 hover:text-cyan">
                <Target className="h-3 w-3" /> SCENARIO WATCH TRIGGERS
              </summary>
              <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-warn">
                {s.watch.map((w) => (
                  <li key={w}>▸ {w}</li>
                ))}
              </ul>
            </details>
          </article>
        ))}
        <p className="flex items-start gap-1.5 font-mono text-[9px] leading-relaxed text-muted xl:col-span-3">
          <Info className="mt-px h-3 w-3 shrink-0" /> {d.methodology} Precedent figures are approximate historical context, not forecasts.
        </p>
      </div>
    </div>
  );
}
