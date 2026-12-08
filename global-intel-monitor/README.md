# Global Intel Monitor

Dark-mode operations dashboard: live macro telemetry, a geospatial cyber/maritime/geopolitical threat map, an aggregated intel wire, and a heuristic cross-asset pattern engine.

Next.js 15 (App Router), TypeScript, Tailwind CSS, MapLibre GL, rss-parser.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start   # production
```

Optional: copy `.env.example` to `.env.local` and set `URLHAUS_AUTH_KEY` (free from https://auth.abuse.ch/). abuse.ch requires an Auth-Key for the URLhaus API. Without one, that source shows `DOWN` and everything else keeps working.

## Data sources

| Panel | Route | Upstream | Poll / server cache |
|---|---|---|---|
| Telemetry bar | `/api/markets` | CoinGecko (BTC, falls back to Yahoo `BTC-USD`), Yahoo Finance v8 chart (`GC=F`, `CL=F`, `BZ=F`, `DX-Y.NYB`) | 45s / 40s |
| Threat map | `/api/events` | GDELT 2.0 event exports (15-min files), CISA KEV, abuse.ch URLhaus (+ ip-api.com batch geolocation), headlines geocoded from the news wire | 90s / 5–30 min per source |
| Economic calendar | `/api/calendar` | Forex Factory weekly calendar feed (high-impact releases only: rate decisions, CPI, NFP, GDP...) | 10 min |
| Intel wire | `/api/news` | BBC World, Al Jazeera, BleepingComputer, The Hacker News, OilPrice.com RSS | 60s / 55s |
| Pattern engine | `/api/correlation` | Computed from the three above | 60s |

Every upstream call has a timeout and goes through a stale-while-error cache (`src/lib/cache.ts`). When a source fails, the last good data is served with a `CACHED` pill. A source with no data yet shows `DOWN`, and its error appears in the tooltip.

## Accuracy caveats

- **"24h change"** for futures and DXY is measured against the prior session close (Yahoo `chartPreviousClose`). For BTC from CoinGecko it is a rolling 24h change. Each ticker's tooltip states its basis.
- **History log:** every collector run appends one line (score, components, signals, all 10 prices, event and news counts) to `history/YYYY-MM.jsonl` on the `monitor-history` branch, and saves the week's high-impact calendar to `history/calendar/`. Use it to back-test the score before relying on it.
- **The economic calendar has forecasts and previous values, not actual results,** and covers the current week only. Check releases at the source.
- **GDELT events are machine-coded from news, not confirmed incidents.** The GEO 2.0 API was retired, so the monitor reads GDELT's raw 15-minute event exports. It keeps only armed clashes, assaults, mass violence and cross-border force posture, and drops business, court and other non-conflict stories. Some miscoding still gets through (for example, a plane crash coded as a clash), and a country-level location is placed at the country's centre point. Treat each event as a lead and check its source link. These events feed the 24h incident-velocity part of the score.
- **CISA KEV entries are plotted at the vendor's HQ**, which is approximate (`geoPrecision: approx`) and is not where an attack came from. KEV `dateAdded` is a date only, so use the `7D` window to see them.
- **URLhaus hosts** are geolocated with ip-api.com. If that lookup fails, the host's ccTLD country centroid is used instead.
- **News-derived pins** are geocoded from headline text to a country or hotspot centroid.
- **The escalation score and pattern thresholds are heuristics and have not been backtested.** The weights are documented in `src/lib/correlation.ts`. Historical precedents are approximate context, not forecasts.

## Layout

```
src/app/api/{markets,events,news,correlation}/route.ts   server routes (nodejs, no-store)
src/lib/        cache, markets, events, news, correlation, geo, classify, types, utils, audio
src/hooks/      usePolling, useLocalStorage (SSR-safe), useNow
src/components/ Dashboard, IntelProvider (shared state + polling), Header, TelemetryBar, ThreatMap,
                InspectorDrawer, NewsPanel, BottomDock, PatternEngine, RuleBuilder, InvestigationBoard
```

Pins, custom rules, notes and the mute setting are stored in `localStorage` under keys prefixed `gim.`.
