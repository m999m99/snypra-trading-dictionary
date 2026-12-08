'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type Map as MLMap, type Marker, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, Globe2, Layers } from 'lucide-react';
import { useIntel } from './IntelProvider';
import { Pill, StatusPill } from './ui';
import { useNow } from '@/hooks/useNow';
import { CHOKEPOINTS } from '@/lib/geo';
import { CATEGORY_META, cn, timeAgo } from '@/lib/utils';
import type { EventCategory, IntelEvent } from '@/lib/types';

const STYLE_URL = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#070B14' } }],
};

type CatFilter = 'ALL' | EventCategory;
const WINDOWS = [
  { k: '1H', ms: 3600_000 },
  { k: '6H', ms: 6 * 3600_000 },
  { k: '24H', ms: 24 * 3600_000 },
  { k: '7D', ms: 7 * 24 * 3600_000 },
] as const;

const GLOBAL_VIEW = { center: [30, 22] as [number, number], zoom: 1.6 };

function pinElement(e: IntelEvent, isNew: boolean, onClick: () => void): HTMLDivElement {
  const color = CATEGORY_META[e.category].color;
  const size = 7 + Math.round(e.severity * 0.9);
  const el = document.createElement('div');
  el.className = 'gim-pin';
  el.style.setProperty('--pin', color);
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.title = `[${CATEGORY_META[e.category].short} · SEV ${e.severity}] ${e.title}`;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', e.title);
  el.innerHTML = `${isNew || e.severity >= 9 ? '<span class="gim-ring"></span><span class="gim-ring gim-ring-2"></span>' : ''}<span class="gim-dot"></span>`;
  el.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onClick();
  });
  return el;
}

export default function ThreatMap() {
  const { events, newEventIds, setSelectedEvent, selectedEvent } = useIntel();
  const now = useNow(30_000);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markersRef = useRef<Map<string, { marker: Marker; isNew: boolean }>>(new Map());
  const [ready, setReady] = useState(false);
  const [basemapOffline, setBasemapOffline] = useState(false);
  const [cat, setCat] = useState<CatFilter>('ALL');
  const [win, setWin] = useState<(typeof WINDOWS)[number]['k']>('24H');

  /* ---- init map ---- */
  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    let map: MLMap | null = null;

    (async () => {
      let style: string | StyleSpecification = STYLE_URL;
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 6000);
        const r = await fetch(STYLE_URL, { signal: ctrl.signal });
        clearTimeout(t);
        if (!r.ok) throw new Error(String(r.status));
        style = (await r.json()) as StyleSpecification;
      } catch {
        style = FALLBACK_STYLE;
        if (!cancelled) setBasemapOffline(true);
      }
      if (cancelled || !containerRef.current) return;

      map = new maplibregl.Map({
        container: containerRef.current,
        style,
        center: GLOBAL_VIEW.center,
        zoom: GLOBAL_VIEW.zoom,
        attributionControl: { compact: true },
        renderWorldCopies: true,
      });
      mapRef.current = map;
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

      map.on('error', (e) => {
        // Tile hiccups shouldn't crash the console; keep it quiet but visible in dev tools.
        console.warn('[map]', e.error?.message ?? e);
      });

      map.on('load', () => {
        if (!map) return;
        map.addSource('chokepoints', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: CHOKEPOINTS.map((c) => ({
              type: 'Feature',
              properties: { id: c.id, name: c.name },
              geometry: { type: 'Polygon', coordinates: [c.polygon] },
            })),
          },
        });
        map.addLayer({ id: 'choke-fill', type: 'fill', source: 'chokepoints', paint: { 'fill-color': '#F59E0B', 'fill-opacity': 0.12 } });
        map.addLayer({
          id: 'choke-line',
          type: 'line',
          source: 'chokepoints',
          paint: { 'line-color': '#F59E0B', 'line-width': 1.2, 'line-dasharray': [3, 2], 'line-opacity': 0.85 },
        });
        for (const c of CHOKEPOINTS) {
          const el = document.createElement('div');
          el.className = 'gim-choke-label';
          el.textContent = c.name.toUpperCase();
          new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([c.center[0], c.center[1] + 1.4]).addTo(map);
        }
        setReady(true);
      });

      map.on('click', () => setSelectedEvent(null));
    })();

    const markers = markersRef.current;
    return () => {
      cancelled = true;
      markers.forEach(({ marker }) => marker.remove());
      markers.clear();
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- filtered events ---- */
  const winMs = WINDOWS.find((w) => w.k === win)!.ms;
  const inWindow = useMemo(() => {
    const list = events.data?.events ?? [];
    if (now == null) return list;
    return list.filter((e) => now - new Date(e.timestamp).getTime() <= winMs);
  }, [events.data, now, winMs]);
  const filtered = useMemo(() => (cat === 'ALL' ? inWindow : inWindow.filter((e) => e.category === cat)), [inWindow, cat]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: inWindow.length };
    for (const e of inWindow) c[e.category] = (c[e.category] ?? 0) + 1;
    return c;
  }, [inWindow]);

  /* ---- sync markers ---- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const want = new Map(filtered.map((e) => [e.id, e]));
    const markers = markersRef.current;
    for (const [id, m] of markers) {
      const stillNew = newEventIds.has(id);
      if (!want.has(id) || m.isNew !== stillNew) {
        m.marker.remove();
        markers.delete(id);
      }
    }
    // Draw low severity first so critical pins sit on top.
    const toAdd = [...want.values()].filter((e) => !markers.has(e.id)).sort((a, b) => a.severity - b.severity);
    for (const e of toAdd) {
      const isNew = newEventIds.has(e.id);
      const marker = new maplibregl.Marker({ element: pinElement(e, isNew, () => setSelectedEvent(e)) }).setLngLat([e.lng, e.lat]).addTo(map);
      markers.set(e.id, { marker, isNew });
    }
  }, [filtered, ready, newEventIds, setSelectedEvent]);

  /* ---- highlight selected ---- */
  useEffect(() => {
    markersRef.current.forEach(({ marker }, id) => marker.getElement().classList.toggle('gim-pin-selected', id === selectedEvent?.id));
  }, [selectedEvent, filtered]);

  const fly = (center: [number, number], zoom: number) => mapRef.current?.flyTo({ center, zoom, speed: 1.4, essential: true });

  const cats: CatFilter[] = ['ALL', 'CYBER', 'MARITIME_HORMUZ', 'AI_INFRA', 'GEOPOLITICAL'];

  return (
    <div className="relative flex h-full min-h-[420px] flex-col overflow-hidden rounded border border-edge bg-panel">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-edge px-3 py-2">
        <Layers className="mr-1 h-3.5 w-3.5 text-cyan" />
        {cats.map((c) => (
          <Pill key={c} active={cat === c} onClick={() => setCat(c)} color={c === 'ALL' ? undefined : CATEGORY_META[c].color}>
            [{c === 'ALL' ? 'ALL' : CATEGORY_META[c].label}] <span className="opacity-70">{counts[c] ?? 0}</span>
          </Pill>
        ))}
        <span className="mx-1 h-4 w-px bg-edge" />
        {WINDOWS.map((w) => (
          <Pill key={w.k} active={win === w.k} onClick={() => setWin(w.k)}>
            {w.k}
          </Pill>
        ))}
      </div>

      <div className="relative min-h-0 flex-1">
        {/* MapLibre forces position:relative on its container, so size it via an absolute wrapper. */}
        <div className="absolute inset-0">
          <div ref={containerRef} className="h-full w-full" />
        </div>

        {/* Jump buttons */}
        <div className="absolute left-3 top-3 z-10 flex flex-col gap-1">
          <button type="button" onClick={() => fly(GLOBAL_VIEW.center, GLOBAL_VIEW.zoom)} className="gim-jump">
            <Globe2 className="h-3 w-3" /> GLOBAL VIEW
          </button>
          {CHOKEPOINTS.map((c) => (
            <button key={c.id} type="button" onClick={() => fly(c.center, c.zoom)} className="gim-jump">
              <Crosshair className="h-3 w-3" /> {c.name.toUpperCase()}
            </button>
          ))}
        </div>

        {basemapOffline && (
          <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-sm border border-warn/50 bg-obsidian/90 px-2 py-1 font-mono text-[10px] text-warn">
            BASEMAP UNREACHABLE — plotting on blank grid
          </div>
        )}

        {/* Source status */}
        <div className="absolute bottom-3 left-3 z-10 max-w-[70%] rounded border border-edge bg-obsidian/85 p-2 backdrop-blur">
          <div className="mb-1 font-mono text-[9px] tracking-[0.16em] text-muted">GEO INGEST · {filtered.length} PLOTTED</div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {(events.data?.sources ?? []).map((s) => (
              <span key={s.name} className="flex items-center gap-1 font-mono text-[10px] text-slate-300" title={s.error ?? ''}>
                {s.name} <span className="text-muted">{s.count}</span> <StatusPill status={s.status} />
              </span>
            ))}
            {!events.data && <StatusPill status={events.error ? 'DOWN' : 'LOADING'} />}
          </div>
          {events.data && now != null && (
            <div className="mt-1 font-mono text-[9px] text-muted" suppressHydrationWarning>
              swept {timeAgo(events.data.fetchedAt, now)}
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="absolute bottom-3 right-3 z-10 rounded border border-edge bg-obsidian/85 p-2 font-mono text-[10px] backdrop-blur">
          {(Object.keys(CATEGORY_META) as EventCategory[]).map((k) => (
            <div key={k} className="flex items-center gap-1.5 text-slate-300">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: CATEGORY_META[k].color }} /> {CATEGORY_META[k].label}
            </div>
          ))}
          <div className={cn('mt-1 flex items-center gap-1.5 text-warn')}>
            <span className="h-2 w-3 border border-dashed border-warn bg-warn/20" /> CHOKEPOINT GEOFENCE
          </div>
        </div>
      </div>
    </div>
  );
}
