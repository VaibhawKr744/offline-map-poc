import type L from 'leaflet'

// Standard slippy-map math: lat/lng -> tile x/y at a zoom level.
// The world at zoom z is a 2^z × 2^z grid of 256px tiles.
function lngToTileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * 2 ** z)
}

function latToTileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z)
}

export function tileUrlsForArea(bounds: L.LatLngBounds, zoomFrom: number, zoomTo: number): string[] {
  const urls: string[] = []
  for (let z = zoomFrom; z <= zoomTo; z++) {
    const xMin = lngToTileX(bounds.getWest(), z)
    const xMax = lngToTileX(bounds.getEast(), z)
    const yMin = latToTileY(bounds.getNorth(), z) // north = smaller y
    const yMax = latToTileY(bounds.getSouth(), z)
    for (let x = xMin; x <= xMax; x++) {
      for (let y = yMin; y <= yMax; y++) {
        urls.push(`https://tile.openstreetmap.org/${z}/${x}/${y}.png`)
      }
    }
  }
  return urls
}

// Fetch every tile so the service worker's CacheFirst rule stores it.
// The prefetcher doesn't cache anything itself — it just generates the
// "visits"; the SW toll booth does the storing, same as normal browsing.
export async function prefetchTiles(
  urls: string[],
  onProgress: (done: number, total: number) => void,
): Promise<{ ok: number; failed: number }> {
  let done = 0
  let failed = 0
  const CONCURRENCY = 6

  const queue = [...urls]
  async function worker() {
    while (queue.length > 0) {
      const url = queue.shift()!
      try {
        // no-cors matches how Leaflet's <img> tiles load; the SW caches
        // the opaque response fine (cacheableResponse statuses [0, 200])
        await fetch(url, { mode: 'no-cors' })
      } catch {
        failed++
      }
      done++
      onProgress(done, urls.length)
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  return { ok: done - failed, failed }
}
