# CLAUDE.md — Offline PWA PoC

## Project Purpose
Proof-of-concept to validate whether a React PWA can reliably support **offline-first workflows** for a field-data-collection style app (forms, PDFs, images, map annotations) with **automatic background sync** once connectivity returns.

This is a learning/validation PoC, not production code — priority is proving each mechanism works, not polish.

## Stack
- Vite + React + TypeScript
- `vite-plugin-pwa` (Workbox under the hood) for service worker + caching
- `idb` for IndexedDB wrapper (queue storage)
- `leaflet` + `react-leaflet` + `leaflet-draw` for offline map + drawing
- No backend yet — mock API endpoints (or a tiny local Express/json-server) to simulate submit/upload success & failure

## Core Architecture Pattern
1. **Service worker** (Workbox, via `vite-plugin-pwa`) — precaches app shell, runtime-caches map tiles and static assets (PDFs/images) with appropriate strategies (CacheFirst for tiles, StaleWhileRevalidate for docs).
2. **IndexedDB queue** — every offline write (form submit, image upload, map annotation) is stored as a record with a status: `pending | syncing | synced | failed`.
3. **Sync trigger** — `window.addEventListener('online', ...)` as universal fallback, plus Background Sync API where supported (not iOS Safari — always need the fallback).
4. **Retry logic** — exponential backoff on failed sync attempts, capped retry count, record stays `failed` with a manual "retry" option in UI after max attempts.

Remember: don't just cache raw JSON files or full documents — store structured records with status metadata so retry/failure/staleness can be tracked and shown in UI.

## Test Scenarios To Validate

### 1. Bore Log Form (generic form submission)
- Build a generic multi-field form (this stands in for any real form later).
- On submit: if `navigator.onLine`, POST directly. If offline, save to IndexedDB queue with status `pending`.
- Verify UI reflects queued state clearly (e.g., "3 pending submissions" indicator).

### 2. Network Queue on Failed Request
- Simulate a submit that fails due to no connection (not just user-toggled offline — actual failed fetch).
- Confirm it lands in the same IndexedDB queue as the offline case (single unified queue, not two code paths).

### 3. Retry on Failed Request
- When back online, auto-attempt sync for all `pending`/`failed` records.
- On failure (e.g., mock 500 or timeout), increment retry count, apply backoff, stop after N attempts and mark `failed` with reason.
- Confirm partial failures don't block other queued items from syncing.

### 4. Stale Cached Data Access (long offline periods)
- Verify a project/detail page + associated PDF, once visited online, remains accessible fully offline after days (not just a quick reload).
- Test cache expiration config (`maxAgeSeconds`) — confirm behavior when cache expires while still offline (should probably still serve stale-if-offline rather than fail).

### 5. Image Upload Offline → Sync
- Upload an image while offline — store the actual blob in IndexedDB (not just a path).
- On reconnect, verify: upload succeeds and file arrives uncorrupted on server (checksum/size compare), OR fails gracefully and retries per scenario 3.
- Test with a large-ish image to check IndexedDB blob storage limits/performance.

### 6. Offline Map + Drawing
- Confirm map tiles for a pre-visited area are available fully offline (Leaflet + cached OSM tiles via service worker).
- User draws a line/polygon offline using `leaflet-draw` → output GeoJSON saved to IndexedDB queue.
- On reconnect, GeoJSON annotation auto-uploads like any other queued record.

## Open Questions To Answer During PoC
- Does Background Sync actually fire reliably across Chrome/Edge/Firefox, or do we lean entirely on the `online` event fallback?
- What's the real IndexedDB storage ceiling for images/PDFs on mobile browsers?
- iOS Safari — how much of this degrades (Background Sync unsupported, storage eviction more aggressive)?

## Dev Notes
- Service workers don't run under `vite dev` — must `npm run build && npm run preview` to test offline behavior.
- Use Chrome DevTools → Application → Service Workers → "Offline" checkbox to simulate disconnection during testing.