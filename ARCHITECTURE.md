# Architecture — how the offline mechanics work

```mermaid
flowchart TB
    subgraph Device["User's device (per-user, scales for free)"]
        UI["React app\n(form / photo / map+draw / queue UI)"]
        SW["Service worker (Workbox)\nread path — files coming IN"]
        subgraph SWCaches["Cache Storage"]
            PC["precache\napp shell (JS/CSS/HTML)"]
            TC["osm-tiles\nCacheFirst, LRU 2000/30d"]
            DC["documents\nStaleWhileRevalidate"]
        end
        subgraph IDB["IndexedDB 'offline-poc'"]
            Q["queue store\n{id, type, payload(+Blob), status,\nretryCount, lastError}"]
        end
        SYNC["Sync engine\ntriggers: startup · online event ·\n30s interval · manual\nbackoff 2s×2ⁿ, cap 5 → failed"]
    end

    subgraph Server["Backend (mock here; real one owns scale)"]
        API["/api/submissions · /api/uploads (sha256) ·\n/api/annotations  — NetworkOnly, never cached"]
        DOCS["/docs/*.pdf"]
        TILES["tile server (OSM in PoC;\nown provider in production)"]
    end

    UI -- "page load / tiles / docs" --> SW
    SW -- "cache hit (works offline)" --> SWCaches
    SW -- "miss → fetch & store" --> TILES
    SW -- "miss → fetch & store" --> DOCS
    UI -- "submit: online → direct POST\nany failure → enqueue" --> Q
    UI -- "direct POST when online+healthy" --> API
    SYNC -- "drain pending, flip statuses" --> Q
    SYNC -- "POST JSON / raw blob,\nverify sha256" --> API
```

Two independent systems, cleanly split by direction of data flow:

| System | Owns | Direction |
|---|---|---|
| **Service worker** (Workbox via `vite-plugin-pwa`) | Files the server sends us: app shell, map tiles, documents | read path |
| **IndexedDB queue** (`idb` wrapper) | Data we owe the server: form submits, photos, map annotations | write path |

Neither knows the other exists. The service worker never caches `/api`
(explicit `NetworkOnly` rule) so cached responses can never mask real
failures from the sync logic.

## Service worker (src: generated `dist/sw.js`, config in `vite.config.ts`)

- **Precache**: every built JS/CSS/HTML asset is listed in the worker
  with a content hash at build time. First visit downloads all of it;
  after that the app opens with no network. Redeploys only re-fetch
  changed files (hash diff), old entries are purged.
- **Runtime caching**, per content type:
  - OSM tiles → `CacheFirst` (`osm-tiles` cache, LRU 2000 entries /
    30 days, maxEntries 5000). Tiles are immutable, so never revalidate.
    A tile is available offline iff it was requested once.
  - **"Save current area offline"** (`src/lib/tilePrefetch.ts`) builds
    on exactly that: slippy-map math converts the viewport bounds to the
    x/y/z tile grid for current zoom → 19, then plain `fetch()`es each
    URL (6 concurrent, no-cors) — the SW's CacheFirst rule does the
    storing. Capped at 1500 tiles per save to force a tight frame
    (tile count ~4x per zoom level; a site at zoom 15–16 ≈ 500–1000
    tiles ≈ ~2–5 MB).
  - `/docs/` → `StaleWhileRevalidate` (serve cached instantly, refresh
    in background). Expiry set to 120s deliberately, to test
    expired-while-offline behavior.
- **Gotchas we hit** (all fixed in config, worth knowing):
  - Runtime `urlPattern` regexes match the **full URL**, not the path —
    `^\/api\//` never matches anything.
  - The SPA navigation fallback serves `index.html` for any navigation
    request, including iframes — `/docs/*.pdf` in an iframe returned
    the app recursively until added to `navigateFallbackDenylist`.
  - New workers sit in "waiting" while any tab runs the old one — the
    classic skipWaiting dance. `registerType: 'autoUpdate'` handles
    production; during dev use DevTools "Update on reload".

## IndexedDB queue (`src/lib/queue.ts`)

One object store `queue`, keyed by client-generated UUID, with a
`by-status` index. Single unified queue for all write types:

```ts
{
  id: string            // UUID, doubles as an idempotency key for a real backend
  type: 'form' | 'image' | 'annotation'   // selects endpoint + body encoding
  payload: unknown      // form JSON / GeoJSON / { blob: Blob, sha256, ... }
  status: 'pending' | 'syncing' | 'synced' | 'failed'
  retryCount: number
  createdAt / lastAttemptAt / lastError
}
```

Design points:

- **Status metadata over raw data dumps** — every record tracks its own
  lifecycle, which is what makes per-record retry, failure isolation,
  and "3 pending" UI possible.
- **Blobs are stored natively** (no base64): the `image` payload holds
  the actual `Blob`. A sha256 (WebCrypto) is computed at enqueue time
  and compared against the server's hash after upload — a mismatch is a
  failed attempt. Verified bit-for-bit round trips.
- **One code path for offline and failed requests**: submit handlers try
  `fetch` when online and enqueue on *any* failure (network error or
  non-2xx). `navigator.onLine` is only used as a skip-optimization and
  UI hint — never trusted, since it means "interface up", not "internet
  works".
- Schema versioning (`openDB(name, version, { upgrade })`) only guards
  object stores/indexes, not record fields — adding fields to records
  is free; adding a store later is a 3-line versioned migration that
  preserves existing data.

## Sync engine (`src/lib/sync.ts`)

`processQueue()` walks all `pending` records sequentially, each in its
own try/catch (a poisoned record can't block the rest):
mark `syncing` → POST (JSON, or raw blob bytes for images) → `synced`,
or increment `retryCount` and reschedule.

- **Backoff**: `2s × 2^(attempts−1)` (2s → 4s → 8s → 16s) via a single
  `setTimeout` after a pass with failures.
- **Cap**: after 5 attempts a record becomes `failed` permanently —
  only a manual Retry (resets counter) revives it. Prevents eternal
  retries of never-succeeding payloads.
- **Four triggers**, because no single one is reliable:
  1. app startup, 2. `online` event, 3. 30s interval safety-net,
  4. manual "Sync now". We observed the `online` event silently not
  firing on reconnect (macOS Chrome) — trigger layering is mandatory,
  not paranoia. Background Sync API could be a fifth on Chromium, but
  it's absent on iOS so the fallbacks must exist anyway.
- Concurrency guard (`syncing` flag) prevents overlapping passes.
  Multi-tab is unguarded in the PoC — production would add a Web Lock
  plus server-side idempotency on the record UUID.

## Field-tested findings worth keeping

- HTTP headers are Latin-1: macOS screenshot filenames (narrow no-break
  space) threw inside `fetch` before any network I/O. Filenames now
  travel URI-encoded in `X-File-Name`. Real APIs should carry names in
  multipart/JSON instead.
- Browser storage is per-origin: `localhost:5173` (dev) and
  `localhost:4173` (preview) have separate IndexedDBs and caches.
  A dev-mode queue doesn't appear in preview. Disappears in production
  (one origin) — but means offline queues don't survive a domain change.
- Synced records are kept (not deleted) for visibility in the PoC;
  production would archive/prune them.

## Map provider choice (production note)

The offline-tile approach only works because Leaflet requests **plain
raster tile URLs** (`.../z/x/y.png`) — ordinary GETs the service worker
can intercept and cache, from a provider whose terms allow it.

- **Google Maps: not an option for offline web.** The JS API's terms
  prohibit caching/storing map content, there is no offline mode for the
  web API, and its tiles aren't served as cacheable plain URLs. (Offline
  areas in the Google Maps *app* are a native-app feature, not available
  to third parties.)
- **What works**: any provider serving standard XYZ raster tiles —
  self-hosted from OpenStreetMap data (OpenMapTiles/TileServer GL), or
  commercial (MapTiler, Stadia, Thunderforest…) whose plan permits
  offline caching. Leaflet stays as the rendering library either way.
- Vector-tile stacks (MapLibre GL) can also be cached offline and look
  sharper, at the cost of a more involved setup — a production decision,
  not a feasibility one.

## Mock server (`mock-server/server.js`)

Express on :4000, proxied under `/api` and `/docs`. In-memory only —
the durable store under test is the client's. Failure injection:
`POST /api/chaos {"failNext":N,"status":500}` fails the next N requests;
`?delay=ms` on any request for timeout testing; stopping the process
simulates a dead backend. `/api/uploads` returns `{size, sha256}` of the
received bytes for integrity verification; `GET /api/received` dumps
everything for assertions.
