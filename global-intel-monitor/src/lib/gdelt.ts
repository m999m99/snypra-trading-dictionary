/**
 * GDELT 2.0 Event Database reader.
 *
 * The GDELT GEO 2.0 API is retired (HTTP 404). The raw event exports are GDELT's core
 * product: a new tab-separated file every 15 minutes, each row a machine-coded event with
 * actors, a CAMEO event code and geocoded coordinates. We read the latest few files,
 * keep armed or cross-border conflict and force-posture events with repeat coverage, and
 * cluster near-duplicates. Rows are machine-coded: expect some misgeocoding and noise.
 */
import { inflateRawSync } from 'node:zlib';
import { fetchWithTimeout } from './cache';
import { stableId } from './classify';
import { CHOKEPOINTS, pointInPolygon } from './geo';
import type { IntelEvent } from './types';

const LASTUPDATE_URL = 'https://data.gdeltproject.org/gdeltv2/lastupdate.txt';
const FILE_URL = (ts: string) => `https://data.gdeltproject.org/gdeltv2/${ts}.export.CSV.zip`;
const WINDOW_MS = 24 * 3600_000;
const MAX_EVENTS = 250;
const MIN_CLUSTER_MENTIONS = 4;

// Column indexes in the GDELT 2.0 event export (61 columns).
const C = {
  id: 0,
  actor1Name: 6,
  actor1Country: 7,
  actor1Type: 12,
  actor2Name: 16,
  actor2Country: 17,
  actor2Type: 22,
  isRoot: 25,
  eventCode: 26,
  rootCode: 28,
  quadClass: 29,
  goldstein: 30,
  numMentions: 31,
  numSources: 32,
  geoType: 51,
  geoName: 52,
  geoCountry: 53,
  lat: 56,
  lng: 57,
  dateAdded: 59,
  url: 60,
} as const;

/** CAMEO root codes we keep, with display label and base severity. */
const ROOTS: Record<string, { label: string; sev: number }> = {
  '15': { label: 'Military force posture', sev: 4 },
  '18': { label: 'Assault', sev: 6 },
  '19': { label: 'Armed clash', sev: 7 },
  '20': { label: 'Mass violence', sev: 9 },
};

// Actor type codes that make an event a security/conflict story rather than local crime.
const ARMED_TYPES = new Set(['MIL', 'REB', 'INS', 'SEP']);
const STATE_TYPES = new Set(['MIL', 'GOV']);

// Match whole URL-slug words only ("port" must not hit "report", "ship" not "relationship").
const MARITIME_URL = /(^|[^a-z])(hormuz|tankers?|vessels?|ships?|shipping|maritime|navy|naval|houthis?|red-?sea|strait|ports?|coast-?guard|frigates?|warships?)([^a-z]|$)/i;
const CYBER_URL = /(^|[^a-z])(cyber\w*|hack\w*|ransomware|malware|breach\w*)([^a-z]|$)/i;
// Actor roles that mark a non-conflict story (business, courts, schools, health...).
const NON_CONFLICT_TYPES = new Set(['BUS', 'EDU', 'MED', 'ENV', 'AGR', 'LAB', 'JUD', 'SPT', 'HLH', 'ELI']);

// Previous run's GDELT events, so a 24h picture builds up across 15-minute files.
const g = globalThis as unknown as { __gimGdelt?: Map<string, IntelEvent> };
const carried = (g.__gimGdelt ??= new Map());

export function seedGdelt(prev: IntelEvent[]) {
  for (const e of prev) if (e.id.startsWith('gdelt-') && !carried.has(e.id)) carried.set(e.id, e);
}

/**
 * The carried 24h events, for when this run's GDELT download fails. The static collector
 * is a new process every cycle and seeds from the last snapshot, so publishing a snapshot
 * without them would wipe the whole 24h history after a single GDELT outage.
 */
export function carriedGdelt(): IntelEvent[] {
  const cutoff = Date.now() - WINDOW_MS;
  return [...carried.values()]
    .filter((e) => Date.parse(e.timestamp) >= cutoff)
    .sort((a, b) => b.severity - a.severity || b.timestamp.localeCompare(a.timestamp))
    .slice(0, MAX_EVENTS);
}

/* ---------- minimal single-entry ZIP reader (central directory based) ---------- */

export function unzipFirst(buf: Buffer): Buffer {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('GDELT: not a zip file');
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error('GDELT: bad zip directory');
  const method = buf.readUInt16LE(cd + 10);
  const compSize = buf.readUInt32LE(cd + 20);
  const local = buf.readUInt32LE(cd + 42);
  if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('GDELT: bad zip entry');
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + compSize);
  if (method === 0) return Buffer.from(data);
  if (method === 8) return inflateRawSync(data);
  throw new Error(`GDELT: unsupported zip method ${method}`);
}

/* ---------- parsing ---------- */

function parseDateAdded(s: string): string | null {
  if (!/^\d{14}$/.test(s)) return null;
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`;
  return isNaN(Date.parse(iso)) ? null : iso;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

interface Cluster {
  key: string;
  root: string;
  lat: number;
  lng: number;
  place: string;
  precision: IntelEvent['geoPrecision'];
  mentions: number;
  sources: number;
  minGoldstein: number;
  latest: string;
  actors: Map<string, number>;
  urls: string[];
  maritime: boolean;
  cyber: boolean;
}

export function parseExport(tsv: string): IntelEvent[] {
  const clusters = new Map<string, Cluster>();
  for (const line of tsv.split('\n')) {
    const f = line.split('\t');
    if (f.length < 61) continue;
    const root = f[C.rootCode];
    const rule = ROOTS[root];
    if (!rule || f[C.isRoot] !== '1') continue;
    const sources = Number(f[C.numSources]);
    const mentions = Number(f[C.numMentions]);
    // NumSources is ~always 1 within a single 15-min file, so gate on mentions here
    // and on the clustered total below.
    if (!(mentions >= 2)) continue;
    // Keep conflict between armed actors or between two countries; drop domestic crime.
    const types = [f[C.actor1Type], f[C.actor2Type]];
    const c1 = f[C.actor1Country];
    const c2 = f[C.actor2Country];
    const international = !!c1 && !!c2 && c1 !== c2;
    const armed = types.some((t) => ARMED_TYPES.has(t));
    if (!armed && types.some((t) => NON_CONFLICT_TYPES.has(t))) continue;
    if (root === '15' ? !(types.some((t) => STATE_TYPES.has(t)) && international) : root !== '20' && !(armed || international)) continue;
    const lat = Number(f[C.lat]);
    const lng = Number(f[C.lng]);
    const geoType = Number(f[C.geoType]);
    if (!f[C.lat] || !isFinite(lat) || !isFinite(lng) || (lat === 0 && lng === 0) || !geoType) continue;
    const ts = parseDateAdded(f[C.dateAdded]);
    if (!ts) continue;
    const url = f[C.url]?.trim() ?? '';
    const inChoke = geoType !== 1 && CHOKEPOINTS.some((c) => pointInPolygon(lng, lat, c.polygon));
    // Cluster by ~0.25° cell + event family so one story reported many times is one pin.
    const key = `${root}|${(lat * 4).toFixed(0)}|${(lng * 4).toFixed(0)}`;
    let c = clusters.get(key);
    if (!c) {
      c = {
        key, root, lat, lng,
        place: f[C.geoName] || 'Unknown location',
        precision: geoType === 1 ? 'country' : 'city',
        mentions: 0, sources: 0, minGoldstein: 10, latest: ts,
        actors: new Map(), urls: [], maritime: false, cyber: false,
      };
      clusters.set(key, c);
    }
    c.mentions += mentions;
    c.sources += sources;
    c.minGoldstein = Math.min(c.minGoldstein, Number(f[C.goldstein]) || 0);
    if (ts > c.latest) c.latest = ts;
    for (const a of [f[C.actor1Name], f[C.actor2Name]]) if (a) c.actors.set(a, (c.actors.get(a) ?? 0) + mentions);
    if (/^https:\/\//i.test(url) && !c.urls.includes(url) && c.urls.length < 4) c.urls.push(url);
    if (inChoke || MARITIME_URL.test(url)) c.maritime = true;
    if (CYBER_URL.test(url)) c.cyber = true;
  }

  return [...clusters.values()].filter((c) => c.mentions >= MIN_CLUSTER_MENTIONS).map((c) => {
    const rule = ROOTS[c.root];
    const actors = [...c.actors.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([a]) => titleCase(a));
    let sev = rule.sev;
    if (c.mentions >= 20) sev += 1;
    if (c.mentions >= 80) sev += 1;
    if (c.minGoldstein <= -9) sev += 1;
    if (c.maritime && Number(c.root) >= 18) sev += 1;
    sev = Math.max(1, Math.min(10, sev));
    const category: IntelEvent['category'] = c.maritime ? 'MARITIME_HORMUZ' : c.cyber ? 'CYBER' : 'GEOPOLITICAL';
    return {
      id: `gdelt-${stableId(c.key, c.latest.slice(0, 13))}`,
      title: `${rule.label}${actors.length ? ': ' + actors.join(' / ') : ''} — ${c.place}`,
      category,
      severity: sev,
      lat: c.lat,
      lng: c.lng,
      timestamp: c.latest,
      source: 'GDELT 2.0 Events',
      url: c.urls[0] ?? '',
      summary: `Machine-coded from news by GDELT (CAMEO root ${c.root}). ${c.mentions} article mentions in this 15-minute window, geocoded to ${c.place}${c.precision === 'country' ? ' (country centroid)' : ''}. Treat as a lead, not a confirmed incident — verify via the source link.`,
      geoPrecision: c.precision,
    };
  });
}

/* ---------- fetch ---------- */

function prevStamps(latest: string, n: number): string[] {
  const t = Date.UTC(+latest.slice(0, 4), +latest.slice(4, 6) - 1, +latest.slice(6, 8), +latest.slice(8, 10), +latest.slice(10, 12));
  return Array.from({ length: n }, (_, i) => new Date(t - i * 15 * 60_000).toISOString().replace(/[-:T]/g, '').slice(0, 14));
}

export async function loadGdeltEvents(): Promise<IntelEvent[]> {
  const res = await fetchWithTimeout(LASTUPDATE_URL, {}, 10_000);
  const text = await res.text();
  const m = /(\d{14})\.export\.CSV\.zip/.exec(text);
  if (!m) throw new Error('GDELT: lastupdate.txt has no export entry');
  // Last hour of files (covers delayed runs); 2 hours on a cold start.
  const stamps = prevStamps(m[1], carried.size ? 4 : 8);
  const results = await Promise.allSettled(
    stamps.map(async (s) => {
      const r = await fetchWithTimeout(FILE_URL(s), { headers: { Accept: 'application/zip' } }, 20_000);
      return parseExport(unzipFirst(Buffer.from(await r.arrayBuffer())).toString('utf8'));
    }),
  );
  const fresh = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (!fresh.length && results.every((r) => r.status === 'rejected')) {
    throw new Error(`GDELT: export download failed (${(results[0] as PromiseRejectedResult).reason})`);
  }
  for (const e of fresh) carried.set(e.id, e);
  const cutoff = Date.now() - WINDOW_MS;
  for (const [id, e] of carried) if (Date.parse(e.timestamp) < cutoff) carried.delete(id);
  return [...carried.values()]
    .sort((a, b) => b.severity - a.severity || b.timestamp.localeCompare(a.timestamp))
    .slice(0, MAX_EVENTS);
}
