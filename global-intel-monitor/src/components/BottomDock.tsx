'use client';

import { useState } from 'react';
import { BrainCircuit, ClipboardList, Workflow } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { InvestigationBoard } from './InvestigationBoard';
import { PatternEngine } from './PatternEngine';
import { RuleBuilder } from './RuleBuilder';
import { cn } from '@/lib/utils';

type Tab = 'patterns' | 'rules' | 'board';

export function BottomDock() {
  const [tab, setTab] = useState<Tab>('patterns');
  const { correlation, pinnedEvents, pinnedNews, rules } = useIntel();
  const active = correlation.data?.signals.filter((s) => s.active).length ?? 0;

  const tabs: { k: Tab; label: string; icon: typeof Workflow; badge?: number }[] = [
    { k: 'patterns', label: 'PATTERN & SCENARIO ENGINE', icon: BrainCircuit, badge: active },
    { k: 'rules', label: 'CUSTOM RULES', icon: Workflow, badge: rules.length },
    { k: 'board', label: 'INVESTIGATION BOARD', icon: ClipboardList, badge: pinnedEvents.length + pinnedNews.length },
  ];

  return (
    <section className="flex h-full min-h-0 flex-col rounded border border-edge bg-panel">
      <nav className="flex items-center gap-1 overflow-x-auto border-b border-edge px-2">
        {tabs.map(({ k, label, icon: Icon, badge }) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn(
              'flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 font-mono text-[10px] font-bold tracking-[0.14em]',
              tab === k ? 'border-cyan text-cyan' : 'border-transparent text-slate-400 hover:text-slate-200',
            )}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
            {!!badge && (
              <span className={cn('rounded-sm px-1 text-[9px]', k === 'patterns' ? 'bg-threat/20 text-threat' : 'bg-cyan/15 text-cyan')}>{badge}</span>
            )}
          </button>
        ))}
      </nav>
      {/* Keep all tabs mounted so custom-rule alerts keep evaluating in the background. */}
      <div className="relative min-h-0 flex-1">
        <div className={cn('absolute inset-0', tab !== 'patterns' && 'hidden')}>
          <PatternEngine />
        </div>
        <div className={cn('absolute inset-0', tab !== 'rules' && 'hidden')}>
          <RuleBuilder />
        </div>
        <div className={cn('absolute inset-0', tab !== 'board' && 'hidden')}>
          <InvestigationBoard />
        </div>
      </div>
    </section>
  );
}
