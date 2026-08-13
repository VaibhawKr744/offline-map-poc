import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet-draw'
import 'leaflet/dist/leaflet.css'
import 'leaflet-draw/dist/leaflet.draw.css'
import { enqueue } from '../lib/queue'
import { QUEUE_CHANGED } from '../lib/sync'
import { tileUrlsForArea, prefetchTiles } from '../lib/tilePrefetch'

export default function MapView() {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  // "Save area offline": the current viewport is the selected area.
  // Pre-fetch its tiles at the current zoom plus 2 deeper levels — the
  // service worker's CacheFirst rule stores each one as it flies by.
  async function saveAreaOffline() {
    const map = mapRef.current
    if (!map || saving) return
    if (!navigator.onLine) {
      setMessage('You are offline — tiles can only be saved while online')
      return
    }

    // Full detail: from the current zoom all the way down to max (19),
    // so the saved area can be zoomed into completely while offline.
    // Depth is expensive (~4x tiles per level), so the area must be
    // framed tightly — the cap forces that tradeoff.
    const zoomFrom = map.getZoom()
    const zoomTo = 19
    const urls = tileUrlsForArea(map.getBounds(), zoomFrom, zoomTo)

    if (urls.length > 1500) {
      setMessage(
        `That's ${urls.length} tiles for full zoom depth — zoom in closer to your site first (limit 1500)`,
      )
      return
    }

    setSaving(`0 / ${urls.length} tiles…`)
    const { ok, failed } = await prefetchTiles(urls, (done, total) =>
      setSaving(`${done} / ${total} tiles…`),
    )
    setSaving(null)
    setMessage(
      `Area saved for offline: ${ok} tiles cached (zoom ${zoomFrom}–${zoomTo})` +
        (failed ? `, ${failed} failed` : ''),
    )
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current).setView([28.6139, 77.209], 13) // New Delhi
    mapRef.current = map

    // OSM tiles — these requests are what the service worker's CacheFirst
    // rule intercepts. Every tile viewed online becomes available offline.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
    }).addTo(map)

    // Layer that holds the user's drawings + the draw toolbar
    const drawnItems = new L.FeatureGroup()
    map.addLayer(drawnItems)

    const drawControl = new L.Control.Draw({
      draw: {
        polyline: { shapeOptions: { color: '#aa3bff', weight: 4 } },
        polygon: { shapeOptions: { color: '#aa3bff' } },
        rectangle: { shapeOptions: { color: '#aa3bff' } },
        // markers/circles disabled: markers need icon-asset wrangling under
        // bundlers, and circles aren't valid GeoJSON — not worth it for a PoC
        marker: false,
        circle: false,
        circlemarker: false,
      },
      edit: { featureGroup: drawnItems },
    })
    map.addControl(drawControl)

    // Fires when the user finishes a shape. Convert to GeoJSON, queue it —
    // from here it's just another record: sync, retry, backoff all apply.
    map.on(L.Draw.Event.CREATED, async (event) => {
      const layer = (event as L.DrawEvents.Created).layer
      drawnItems.addLayer(layer)

      const geojson = (layer as L.Polyline).toGeoJSON()
      await enqueue('annotation', geojson)
      window.dispatchEvent(new Event(QUEUE_CHANGED))
      setMessage(
        navigator.onLine
          ? `${geojson.geometry.type} queued — sync engine will upload it`
          : `Offline — ${geojson.geometry.type} queued as pending`,
      )
    })

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  return (
    <div className="map-view">
      <p className="hint">
        Pan/zoom while online to cache tiles for this area. Draw a line or polygon with the
        toolbar — the GeoJSON goes into the same offline queue as forms and photos.
      </p>
      <div ref={containerRef} className="map-container" />
      <div className="map-actions">
        <button onClick={saveAreaOffline} disabled={!!saving}>
          {saving ? `Saving… ${saving}` : 'Save current area offline'}
        </button>
      </div>
      {message && <p className="form-message">{message}</p>}
    </div>
  )
}
