# Offline Field Data PoC

Proof-of-concept: a React PWA where field workers can record work data
(forms, photos, map markings) **fully offline**, with **automatic upload
when connectivity returns**.

## How to run (fresh clone)

Requires Node 20+.

```bash
npm install
```

Then two terminals:

```bash
# Terminal 1 — mock API server (stands in for the real backend)
npm run api

# Terminal 2 — build the app and serve it
npm run build && npm run preview
```

Open **http://localhost:4173**

That's it. `preview` serves the real production build including the
service worker, so every feature (offline loading, caching, sync) works.
Don't use `npm run dev` for offline testing — service workers don't run
under the dev server.

### Trying the offline flow

1. Open the app once while online (this installs the service worker and
   caches the app). Visit the Map tab and pan around your work area.
2. Turn WiFi off (a real toggle is more reliable than the DevTools
   "Offline" checkbox for this).
3. Reload — the app still loads. Submit a bore log, add a photo, draw on
   the map. Everything queues (see the Sync Queue tab).
4. Turn WiFi back on — queued records upload automatically (within ~30s,
   or press "Sync now").
5. Verify the data arrived: http://localhost:4000/api/received

Useful extras:

- `http://localhost:4000/api/received` — everything the mock server got
- Simulate server failures (tests retry/backoff):
  `curl -X POST localhost:4000/api/chaos -H 'Content-Type: application/json' -d '{"failNext":3,"status":500}'`
- DevTools → Application → IndexedDB → `offline-poc` → `queue` shows the
  stored records; Cache Storage shows cached app files, map tiles, docs.
- After pulling code changes, rebuild (`npm run build`) and reload the
  page twice (or tick DevTools → Application → Service Workers →
  "Update on reload") so the new service worker takes over.

## Feasibility summary (for stakeholders)

**The core requirement works and is proven by this PoC:**

- Workers can open the app with **no connectivity at all** and record
  bore logs, photos, and map markings.
- Every record is stored safely **on the device** and survives closing
  the app, restarting the phone, or days without signal.
- When connectivity returns, records **upload automatically** — with
  automatic retries if the connection is flaky, and nothing is lost if
  an upload fails (it stays queued and shows its status to the user).
- Photos were verified to arrive **bit-for-bit intact** (checksum
  compare) after being stored offline and uploaded later.
- This is the same architecture used by mature products (Google Docs
  offline, field tools like Fulcrum) — not an experiment.

**Caveats to be upfront about:**

- **The map needs one online visit first.** Offline maps work by caching
  the map imagery the worker viewed while online — an area never viewed
  online shows blank tiles offline. Same for documents: opened once
  online → readable offline.
- **The PoC includes the answer to that**: a **"Save current area
  offline"** button on the Map tab — frame your work area, press it, and
  every tile from the current zoom down to maximum detail is
  pre-downloaded (~2 MB for a typical site). The saved area is then
  fully zoomable offline. In production the same mechanism runs per
  project site (bounds from the API) and would extend to a project's
  documents.
- **iPhone browsers are the weakest platform**: offline still works, but
  iOS can evict cached data of rarely-used web apps more aggressively.
  Queued *work records* are the most durable class of storage, but this
  deserves a targeted test on real devices before rollout.
- **Scale concerns live in the backend, not the app.** Each user's
  device does its own storage, so 1,000 users cost the frontend nothing.
  The real backend must handle everyone syncing at once when a crew
  regains signal (dedupe retried uploads, absorb bursts) — normal,
  well-understood backend work that this PoC intentionally mocked.
- A production map deployment needs its own **tile source** (self-hosted
  or a commercial provider) — the free OpenStreetMap servers aren't
  meant for fleet use.

**Bottom line:** offline-first field data collection in a web app is
feasible, demonstrated end to end here, and the remaining work is
product polish (offline-area button, conflict rules) and standard
backend engineering — not research risk.
