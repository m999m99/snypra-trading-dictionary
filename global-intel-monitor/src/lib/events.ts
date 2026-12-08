import { cached, fetchJson, fetchWithTimeout } from './cache';
import { classifyEvent, scoreSeverity, stableId, stripHtml } from './classify';
import { countryFromHost, geocodeText, jitter, vendorHq } from './geo';
import { getNews } from './news';
import type { EventsResponse, IntelEvent, SourceStatus } from './types';

export const EVENTS_POLL_MS = 90_000;

const GDELT_URL =
  'https://api.gdeltproject.org/api/v2/geo/geo?query=(cyberattack%20OR%20ransomware%20OR%20hormuz%20OR%20tanker%20OR%20missile%20OR%20%22artificial%20intelligence%22%20OR%20outage)&mode=PointData&format=GeoJSON&timespan=24h';
const CISA_KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const URLHAUS_URL = 'https://urlhaus-api.abuse.ch/v1/urls/recent/limit/25/';

// GDELT point data carries no per-point timestamp; remember when we first saw each point.
const g = globalThis as unknown as { __gimFirstSeen?: Map<string, string>; __gimIpGeo?: Map<string, GeoHit | null> };
const firstSeen = (g.__gimFirstSeen ??= new Map());
const ipGeoCache = (g.__gimIpGeo ??= new Map());

/** Restore first-seen times from a previous run (used by the static collector). */
export function seedFirstSeen(entries: Array<{ id: string; timestamp: string }>) {
  for (const e of entries) if (e.id.startsWith('gdelt-') && !firstSeen.has(e.id)) firstSeen.set(e.id, e.timestamp);
}

function seen(id: string): string {
  let t = firstSeen.get(id);
  if (!t) {
    t = new Date().toISOString();
    firstSeen.set(id, t);
    if (firstSeen.size > 5000) firstSeen.delete(firstSeen.keys().next().value as string);
  }
  return t;
}

/* ---------------- GDELT 2.0 GEO ---------------- */

interface GdeltFeature {
  geometry?: { type?: string; coordinates?: [number, number] };
  properties?: { name?: string; count?: number; html?: string; shareimage?: string };
}

async function loadGdelt(): Promise<IntelEvent[]> {
  const res = await fetchWithTimeout(GDELT_URL, {}, 15_000);
  const text = await res.text();
  let json: { features?: GdeltFeature[] };
  try {
    json = JSON.parse(text);
  } catch {
    // GDELT returns plain-text errors (e.g. rate-limit notices) with HTTP 200.
    throw new Error(`GDELT: non-JSON response: ${text.slice(0, 120)}`);
  }
  const out: IntelEvent[] = [];
  for (const f of json.features ?? []) {
    const c = f.geometry?.coordinates;
    if (!c || c.length < 2 || !isFinite(c[0]) || !isFinite(c[1])) continue;
    const [lng, lat] = c;
    const name = f.properties?.name ?? 'Unknown location';
    const html = f.properties?.html ?? '';
    const count = f.properties?.count ?? 1;
    const links = [...html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => {
      const attrs = m[1];
      return {
        href: /href\s*=\s*"([^"]+)"/i.exec(attrs)?.[1] ?? '',
        text: stripHtml(/title\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] || m[2] || ''),
      };
    });
    const firstUrl = links.find((l) => l.href)?.href ?? '';
    const headlines = links.map((l) => l.text).filter(Boolean);
    const title = headlines[0] ?? `Activity cluster near ${name}`;
    const corpus = `${headlines.join(' ')} ${name}`;
    const id = `gdelt-${stableId(name, lat.toFixed(2), lng.toFixed(2))}`;
    out.push({
      id,
      title,
      category: classifyEvent(corpus),
      severity: scoreSeverity(corpus, count),
      lat,
      lng,
      timestamp: seen(id),
      source: 'GDELT 2.0 GEO',
      url: firstUrl,
      summary: `${count} article mention${count === 1 ? '' : 's'} geolocated to ${name} in the last 24h.${
        headlines.length > 1 ? ' Also: ' + headlines.slice(1, 4).join(' · ') : ''
      } (Timestamp = first seen by this monitor; GDELT point data has no per-point time.)`,
      geoPrecision: 'city',
    });
  }
  return out;
}

/* ---------------- CISA KEV ---------------- */

interface KevVuln {
  cveID: string;
  vendorProject: string;
  product: string;
  vulnerabilityName: string;
  dateAdded: string;
  shortDescription: string;
  requiredAction?: string;
  dueDate?: string;
  knownRansomwareCampaignUse?: string;
}

async function loadKev(): Promise<IntelEvent[]> {
  const json = await fetchJson<{ vulnerabilities?: KevVuln[] }>(CISA_KEV_URL, {}, 20_000);
  const vulns = (json.vulnerabilities ?? [])
    .filter((v) => v.cveID && v.dateAdded)
    .sort((a, b) => b.dateAdded.localeCompare(a.dateAdded))
    .slice(0, 40);
  const now = Date.now();
  return vulns.map((v) => {
    const hq = vendorHq(v.vendorProject);
    const [dx, dy] = jitter(v.cveID, hq.known ? 0.35 : 1.2);
    const ts = new Date(`${v.dateAdded}T00:00:00Z`);
    const ageDays = (now - ts.getTime()) / 86_400_000;
    let sev = 7;
    if (v.knownRansomwareCampaignUse === 'Known') sev += 2;
    if (ageDays <= 2) sev += 1;
    return {
      id: `kev-${v.cveID}`,
      title: `${v.cveID} · ${v.vendorProject} ${v.product}`,
      category: 'CYBER' as const,
      severity: Math.min(10, sev),
      lat: hq.lat + dy,
      lng: hq.lng + dx,
      timestamp: ts.toISOString(),
      source: 'CISA KEV',
      url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.cveID)}`,
      summary: `${v.vulnerabilityName}. ${v.shortDescription}${
        v.knownRansomwareCampaignUse === 'Known' ? ' Known ransomware campaign use.' : ''
      }${v.dueDate ? ` Federal remediation due ${v.dueDate}.` : ''} Plotted at vendor HQ (${hq.label}) — approximate, not attack origin.`,
      geoPrecision: 'approx' as const,
    };
  });
}

/* ---------------- abuse.ch URLhaus ---------------- */

interface UrlhausEntry {
  id: string;
  url: string;
  url_status: string;
  host: string;
  date_added: string;
  threat: string;
  tags: string[] | null;
  urlhaus_reference: string;
}

interface GeoHit {
  lat: number;
  lng: number;
  label: string;
  precision: IntelEvent['geoPrecision'];
}

/** Resolve hosts/IPs via ip-api.com batch (free, no key, ≤100/request); ccTLD fallback. */
async function geolocateHosts(hosts: string[]): Promise<Map<string, GeoHit | null>> {
  const todo = [...new Set(hosts)].filter((h) => !ipGeoCache.has(h));
  if (todo.length) {
    try {
      const res = await fetchWithTimeout(
        'http://ip-api.com/batch?fields=status,lat,lon,country,city,query',
        { method: 'POST', body: JSON.stringify(todo.slice(0, 100)), headers: { 'Content-Type': 'application/json' } },
        8000,
      );
      const arr = (await res.json()) as Array<{ status: string; lat?: number; lon?: number; country?: string; city?: string; query: string }>;
      for (const r of arr) {
        if (r.status === 'success' && typeof r.lat === 'number' && typeof r.lon === 'number') {
          ipGeoCache.set(r.query, { lat: r.lat, lng: r.lon, label: [r.city, r.country].filter(Boolean).join(', '), precision: 'city' });
        }
      }
    } catch {
      /* fall through to TLD mapping */
    }
    for (const h of todo) {
      if (ipGeoCache.has(h)) continue;
      const c = countryFromHost(h);
      // Only cache TLD guesses briefly-ish by storing them; IP lookups may succeed next sweep.
      ipGeoCache.set(h, c ? { lat: c.lat, lng: c.lng, label: `${c.name} (ccTLD)`, precision: 'country' } : null);
    }
    if (ipGeoCache.size > 4000) ipGeoCache.clear();
  }
  return new Map(hosts.map((h) => [h, ipGeoCache.get(h) ?? null]));
}

async function loadUrlhaus(): Promise<IntelEvent[]> {
  const key = process.env.URLHAUS_AUTH_KEY?.trim();
  const headers: Record<string, string> = {};
  if (key) headers['Auth-Key'] = key;
  let json: { query_status?: string; urls?: UrlhausEntry[] };
  try {
    json = await fetchJson(URLHAUS_URL, { headers }, 10_000);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/HTTP 401|HTTP 403/.test(msg) && !key) throw new Error('URLhaus requires a free Auth-Key (set URLHAUS_AUTH_KEY)');
    throw e;
  }
  if (json.query_status && json.query_status !== 'ok') throw new Error(`URLhaus: ${json.query_status}`);
  const urls = json.urls ?? [];
  const geo = await geolocateHosts(urls.map((u) => u.host));
  const out: IntelEvent[] = [];
  for (const u of urls) {
    const hit = geo.get(u.host);
    if (!hit) continue;
    const [dx, dy] = jitter(u.id, hit.precision === 'country' ? 1.5 : 0.08);
    const d = new Date(u.date_added.replace(' UTC', 'Z').replace(' ', 'T'));
    const tags = (u.tags ?? []).join(', ');
    out.push({
      id: `urlhaus-${u.id}`,
      title: `${u.threat.replace(/_/g, ' ')} host · ${u.host}`,
      category: 'CYBER',
      severity: u.url_status === 'online' ? 7 : 5,
      lat: hit.lat + dy,
      lng: hit.lng + dx,
      timestamp: isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(),
      source: 'abuse.ch URLhaus',
      url: u.urlhaus_reference,
      summary: `Malware distribution URL (${u.url_status}). Tags: ${tags || 'none'}. Hosting geolocated to ${hit.label}. URL defanged: ${u.url.replace(/^http/i, 'hxxp').replace(/\./g, '[.]')}`,
      geoPrecision: hit.precision,
    });
  }
  return out;
}

/* ---------------- News-derived geolocated events ---------------- */

async function newsEvents(): Promise<{ events: IntelEvent[]; ok: boolean }> {
  const news = await getNews();
  const cutoff = Date.now() - 24 * 3600_000;
  const events: IntelEvent[] = [];
  for (const n of news.items) {
    if (new Date(n.publishedAt).getTime() < cutoff) continue;
    const text = `${n.title} ${n.summary}`;
    const place = geocodeText(n.title) ?? geocodeText(n.summary);
    if (!place) continue;
    const [dx, dy] = jitter(n.id, place.precision === 'country' ? 1.4 : 0.4);
    events.push({
      id: `news-${n.id}`,
      title: n.title,
      category: classifyEvent(text),
      severity: scoreSeverity(text),
      lat: place.lat + dy,
      lng: place.lng + dx,
      timestamp: n.publishedAt,
      source: `News · ${n.source}`,
      url: n.link,
      summary: `${n.summary || n.title} — Geocoded from headline text to ${place.name} (${place.precision}-level).`,
      geoPrecision: place.precision,
    });
  }
  return { events, ok: news.sources.some((s) => s.status !== 'DOWN') };
}

/* ---------------- Aggregate ---------------- */

export async function getEvents(): Promise<EventsResponse> {
  const [gdelt, kev, urlhaus, news] = await Promise.all([
    cached('ev:gdelt', 5 * 60_000, loadGdelt, 60_000),
    cached('ev:kev', 30 * 60_000, loadKev, 120_000),
    cached('ev:urlhaus', 5 * 60_000, loadUrlhaus, 120_000),
    newsEvents().catch(() => ({ events: [] as IntelEvent[], ok: false })),
  ]);

  const mk = (name: string, r: { status: SourceStatus['status']; data: IntelEvent[] | null; fetchedAt: number | null; error?: string }): SourceStatus => ({
    name,
    status: r.status,
    count: r.data?.length ?? 0,
    updatedAt: r.fetchedAt ? new Date(r.fetchedAt).toISOString() : null,
    error: r.error,
  });

  const sources: SourceStatus[] = [
    mk('GDELT 2.0 GEO', gdelt),
    mk('CISA KEV', kev),
    mk('abuse.ch URLhaus', urlhaus),
    { name: 'News geocoder', status: news.ok ? 'LIVE' : 'DOWN', count: news.events.length, updatedAt: new Date().toISOString() },
  ];

  const byId = new Map<string, IntelEvent>();
  for (const e of [...(gdelt.data ?? []), ...(kev.data ?? []), ...(urlhaus.data ?? []), ...news.events]) {
    if (e.lat < -85 || e.lat > 85 || e.lng < -180 || e.lng > 180) continue;
    byId.set(e.id, e);
  }
  const events = [...byId.values()].sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, 600);
  return { events, sources, fetchedAt: new Date().toISOString() };
}

