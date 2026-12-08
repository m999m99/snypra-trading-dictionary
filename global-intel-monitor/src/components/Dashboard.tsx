'use client';

import dynamic from 'next/dynamic';
import { IntelProvider } from './IntelProvider';
import { Header } from './Header';
import { TelemetryBar } from './TelemetryBar';
import { NewsPanel } from './NewsPanel';
import { BottomDock } from './BottomDock';
import { InspectorDrawer } from './InspectorDrawer';

// MapLibre touches window/WebGL at import time: client-only.
const ThreatMap = dynamic(() => import('./ThreatMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[420px] items-center justify-center rounded border border-edge bg-panel font-mono text-[11px] tracking-[0.2em] text-muted">
      INITIALISING GEOSPATIAL ENGINE…
    </div>
  ),
});

export function Dashboard() {
  return (
    <IntelProvider>
      <div className="flex min-h-screen flex-col bg-obsidian text-slate-200">
        <Header />
        <TelemetryBar />
        <main className="grid flex-1 grid-cols-1 gap-3 p-3 xl:grid-cols-[1fr_400px] xl:grid-rows-[minmax(460px,1fr)_380px]">
          <div className="relative min-h-[460px] overflow-hidden">
            <ThreatMap />
            <InspectorDrawer />
          </div>
          <div className="h-[620px] xl:row-span-2 xl:h-auto xl:min-h-0">
            <NewsPanel />
          </div>
          <div className="h-[560px] xl:h-auto xl:min-h-0">
            <BottomDock />
          </div>
        </main>
      </div>
    </IntelProvider>
  );
}
