'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Plus, Power, Trash2 } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { sonarPing } from '@/lib/audio';
import { cn, fmtSigned } from '@/lib/utils';
import type { AssetKey, CustomRule, RuleOp } from '@/lib/types';

const ASSET_OPTS: AssetKey[] = ['XAU', 'BTC', 'WTI', 'BRENT', 'DXY', 'US10Y', 'VIX', 'ES', 'EURUSD', 'USDJPY'];
const OP_LABEL: Record<RuleOp, string> = { '>': 'rises above', '<': 'falls below', 'abs>': 'moves ± more than' };

interface Eval {
  mentions: number;
  move: number | null;
  spikeMet: boolean;
  moveMet: boolean;
  firing: boolean;
}

export function RuleBuilder() {
  const { rules, setRules, news, events, markets, muted } = useIntel();
  const [draft, setDraft] = useState({ name: '', keyword: '', minMentions: 3, windowHours: 6, asset: 'WTI' as AssetKey, op: '>' as RuleOp, pct: 1.5 });
  const [err, setErr] = useState<string | null>(null);

  const evals = useMemo(() => {
    const out: Record<string, Eval> = {};
    const now = Date.now();
    for (const r of rules) {
      const kw = r.keyword.toLowerCase();
      const cutoff = now - r.windowHours * 3600_000;
      const newsHits = (news.data?.items ?? []).filter((n) => new Date(n.publishedAt).getTime() >= cutoff && `${n.title} ${n.summary}`.toLowerCase().includes(kw)).length;
      const evHits = (events.data?.events ?? []).filter(
        (e) => new Date(e.timestamp).getTime() >= cutoff && !e.id.startsWith('news-') && `${e.title} ${e.summary}`.toLowerCase().includes(kw),
      ).length;
      const mentions = newsHits + evHits;
      const move = markets.data?.quotes.find((q) => q.key === r.asset)?.changePct ?? null;
      const spikeMet = mentions >= r.minMentions;
      const moveMet = move != null && (r.op === '>' ? move > r.pct : r.op === '<' ? move < r.pct : Math.abs(move) > Math.abs(r.pct));
      out[r.id] = { mentions, move, spikeMet, moveMet, firing: r.enabled && spikeMet && moveMet };
    }
    return out;
  }, [rules, news.data, events.data, markets.data]);

  // Ping once when a rule transitions into firing.
  // Skip the first evaluation once data is present so page load doesn't ping.
  const prevFiring = useRef<Set<string> | null>(null);
  const dataReady = !!markets.data && !!news.data;
  useEffect(() => {
    if (!dataReady) return;
    const firing = new Set(Object.entries(evals).filter(([, e]) => e.firing).map(([id]) => id));
    if (prevFiring.current && !muted && [...firing].some((id) => !prevFiring.current!.has(id))) sonarPing(0.1);
    prevFiring.current = firing;
  }, [evals, muted, dataReady]);

  const add = () => {
    const kw = draft.keyword.trim();
    if (!kw) return setErr('Keyword / region is required');
    if (!isFinite(draft.pct)) return setErr('Asset move % must be a number');
    if (draft.minMentions < 1 || draft.windowHours <= 0) return setErr('Mentions ≥ 1 and window > 0 required');
    setErr(null);
    const rule: CustomRule = {
      id: `r-${Date.now().toString(36)}`,
      name: draft.name.trim() || `${kw.toUpperCase()} × ${draft.asset}`,
      keyword: kw,
      minMentions: Math.round(draft.minMentions),
      windowHours: draft.windowHours,
      asset: draft.asset,
      op: draft.op,
      pct: draft.pct,
      enabled: true,
      createdAt: new Date().toISOString(),
    };
    setRules((p) => [rule, ...p]);
    setDraft((d) => ({ ...d, name: '', keyword: '' }));
  };

  const input = 'rounded-sm border border-edge bg-obsidian px-2 py-1 font-mono text-[11px] text-slate-100 focus:border-cyan/60 focus:outline-none';

  return (
    <div className="grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[380px_1fr]">
      <div className="space-y-2 rounded border border-edge bg-obsidian p-3">
        <div className="font-mono text-[10px] font-bold tracking-[0.16em] text-cyan">CUSTOM PATTERN BUILDER</div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-300">
          <span className="font-bold text-cyan">IF</span>
          <input className={cn(input, 'w-32')} placeholder="keyword / region" value={draft.keyword} onChange={(e) => setDraft({ ...draft, keyword: e.target.value })} />
          <span>≥</span>
          <input type="number" min={1} className={cn(input, 'w-14')} value={draft.minMentions} onChange={(e) => setDraft({ ...draft, minMentions: Number(e.target.value) })} />
          <span>mentions in</span>
          <input type="number" min={1} max={168} className={cn(input, 'w-14')} value={draft.windowHours} onChange={(e) => setDraft({ ...draft, windowHours: Number(e.target.value) })} />
          <span>h</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-300">
          <span className="font-bold text-cyan">+</span>
          <select className={input} value={draft.asset} onChange={(e) => setDraft({ ...draft, asset: e.target.value as AssetKey })}>
            {ASSET_OPTS.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
          <select className={input} value={draft.op} onChange={(e) => setDraft({ ...draft, op: e.target.value as RuleOp })}>
            {(Object.keys(OP_LABEL) as RuleOp[]).map((o) => (
              <option key={o} value={o}>
                {OP_LABEL[o]}
              </option>
            ))}
          </select>
          <input type="number" step={0.1} className={cn(input, 'w-16')} value={draft.pct} onChange={(e) => setDraft({ ...draft, pct: Number(e.target.value) })} />
          <span>%</span>
        </div>
        <div className="flex items-center gap-1.5 font-mono text-[11px]">
          <span className="font-bold text-threat">→ ALERT</span>
          <input className={cn(input, 'flex-1')} placeholder="rule name (optional)" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        {err && <p className="font-mono text-[10px] text-threat">{err}</p>}
        <button type="button" onClick={add} className="flex w-full items-center justify-center gap-1.5 rounded-sm border border-cyan/60 bg-cyan/10 py-1.5 font-mono text-[11px] font-bold text-cyan hover:bg-cyan/20">
          <Plus className="h-3.5 w-3.5" /> ADD RULE
        </button>
        <p className="font-mono text-[9px] leading-relaxed text-muted">
          Mentions = headlines + non-news map events whose text contains the keyword within the window. Asset move = current Δ% from the telemetry bar. Rules persist in this browser.
        </p>
      </div>

      <div className="space-y-2">
        {rules.length === 0 && <div className="rounded border border-dashed border-edge p-6 text-center font-mono text-[11px] text-muted">No custom rules yet. Example: IF “tanker” ≥ 3 in 6h + WTI rises above 1.5% → ALERT</div>}
        {rules.map((r) => {
          const ev = evals[r.id];
          return (
            <div key={r.id} className={cn('flex items-center gap-3 rounded border bg-obsidian p-2.5', ev?.firing ? 'border-threat/70 shadow-[0_0_18px_rgba(255,59,92,0.18)]' : 'border-edge', !r.enabled && 'opacity-50')}>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold text-slate-100">{r.name}</span>
                  {ev?.firing && (
                    <span className="inline-flex animate-blink items-center gap-1 rounded-sm border border-threat bg-threat/15 px-1.5 font-mono text-[9px] font-bold text-threat">
                      <BellRing className="h-2.5 w-2.5" /> ALERT
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-muted">
                  IF “{r.keyword}” ≥ {r.minMentions} in {r.windowHours}h + {r.asset} {OP_LABEL[r.op]} {r.pct}%
                </div>
                {ev && (
                  <div className="mt-0.5 flex gap-3 font-mono text-[10px]">
                    <span className={ev.spikeMet ? 'text-up' : 'text-slate-500'}>mentions {ev.mentions}/{r.minMentions}</span>
                    <span className={ev.moveMet ? 'text-up' : 'text-slate-500'}>
                      {r.asset} {fmtSigned(ev.move, 2, '%')}
                    </span>
                  </div>
                )}
              </div>
              <button type="button" onClick={() => setRules((p) => p.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)))} className={cn('rounded p-1.5', r.enabled ? 'text-up' : 'text-muted')} aria-label="Toggle rule">
                <Power className="h-3.5 w-3.5" />
              </button>
              <button type="button" onClick={() => setRules((p) => p.filter((x) => x.id !== r.id))} className="rounded p-1.5 text-muted hover:text-threat" aria-label="Delete rule">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
